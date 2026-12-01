import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { MoreThan, Repository } from 'typeorm';
import { compareByName, compareByNumericOrder } from '../common/sorting.utils.js';
import { SyncPayloadDto, SyncResponseDto } from '../common/sync/sync.types.js';
import { readSyncEpoch } from './maintenance.service.js';
import { ProductsService } from './products.service.js';
import { resolveUploadsDir } from '../load-env.js';
import {
  Location,
  MealPlanEntry,
  Product,
  ProductCustomField,
  ProductGroup,
  ProductRating,
  ProductStore,
  QuantityUnit,
  ShoppingList,
  ShoppingListItem,
  StockHistory,
  StockItem,
  Store,
  SyncTombstone,
} from '../entities/index.js';

@Injectable()
export class SyncService {
  private readonly logger = new Logger(SyncService.name);

  constructor(
    @InjectRepository(Product)
    private readonly productsRepository: Repository<Product>,
    @InjectRepository(StockItem)
    private readonly stockRepository: Repository<StockItem>,
    @InjectRepository(ShoppingListItem)
    private readonly shoppingItemsRepository: Repository<ShoppingListItem>,
    @InjectRepository(ShoppingList)
    private readonly shoppingListsRepository: Repository<ShoppingList>,
    @InjectRepository(QuantityUnit)
    private readonly unitsRepository: Repository<QuantityUnit>,
    @InjectRepository(ProductGroup)
    private readonly groupsRepository: Repository<ProductGroup>,
    @InjectRepository(Location)
    private readonly locationsRepository: Repository<Location>,
    @InjectRepository(Store)
    private readonly storesRepository: Repository<Store>,
    @InjectRepository(SyncTombstone)
    private readonly tombstonesRepository: Repository<SyncTombstone>,
    @Optional()
    @InjectRepository(ProductRating)
    private readonly productRatingsRepository?: Repository<ProductRating>,
    @Optional()
    @InjectRepository(MealPlanEntry)
    private readonly mealPlanRepository?: Repository<MealPlanEntry>,
    @Optional()
    @InjectRepository(ProductCustomField)
    private readonly customFieldsRepository?: Repository<ProductCustomField>,
    @Optional()
    @InjectRepository(ProductStore)
    private readonly productStoresRepository?: Repository<ProductStore>,
    @Optional()
    private readonly productsService?: ProductsService,
    @Optional()
    @InjectRepository(StockHistory)
    private readonly stockHistoryRepository?: Repository<StockHistory>,
  ) {}

  async sync(householdId: string, payload: SyncPayloadDto, currentUserId?: string): Promise<SyncResponseDto> {
    const serverTime = new Date().toISOString();
    const currentEpoch = readSyncEpoch();
    const epochMismatch = Boolean(payload.syncEpoch && payload.syncEpoch !== currentEpoch);
    const lastSyncDate = !epochMismatch && payload.lastSyncAt ? new Date(payload.lastSyncAt) : null;
    const changes = epochMismatch ? {} : (payload.changes ?? {});

    // 1. Ingest client mutations
    if (changes.catalogs?.units) {
      for (const u of changes.catalogs.units) {
        if (!u.id || !u.name) continue;
        const existing = await this.unitsRepository.findOne({ where: { id: u.id, householdId } });
        if (existing) {
          Object.assign(existing, u);
          await this.unitsRepository.save(existing);
        } else {
          await this.unitsRepository.save(this.unitsRepository.create({ ...u, householdId }));
        }
      }
    }

    if (changes.catalogs?.groups) {
      for (const g of changes.catalogs.groups) {
        if (!g.id || !g.name) continue;
        const existing = await this.groupsRepository.findOne({ where: { id: g.id, householdId } });
        if (existing) {
          Object.assign(existing, g);
          await this.groupsRepository.save(existing);
        } else {
          await this.groupsRepository.save(this.groupsRepository.create({ ...g, householdId }));
        }
      }
    }

    if (changes.catalogs?.locations) {
      for (const l of changes.catalogs.locations) {
        if (!l.id || !l.name) continue;
        const existing = await this.locationsRepository.findOne({ where: { id: l.id, householdId } });
        if (existing) {
          Object.assign(existing, l);
          await this.locationsRepository.save(existing);
        } else {
          await this.locationsRepository.save(this.locationsRepository.create({ ...l, householdId }));
        }
      }
    }

    if (changes.catalogs?.stores) {
      for (const s of changes.catalogs.stores) {
        if (!s.id || !s.name) continue;
        const existing = await this.storesRepository.findOne({ where: { id: s.id, householdId } });
        if (existing) {
          Object.assign(existing, s);
          await this.storesRepository.save(existing);
        } else {
          await this.storesRepository.save(this.storesRepository.create({ ...s, householdId }));
        }
      }
    }

    if (changes.catalogs?.customFields && this.customFieldsRepository) {
      for (const cf of changes.catalogs.customFields) {
        if (!cf.id || !cf.name) continue;
        const existing = await this.customFieldsRepository.findOne({ where: { id: cf.id, householdId } });
        if (existing) {
          Object.assign(existing, cf);
          await this.customFieldsRepository.save(existing);
        } else {
          await this.customFieldsRepository.save(this.customFieldsRepository.create({ ...cf, householdId }));
        }
      }
    }

    if (changes.products) {
      for (const p of changes.products) {
        if (!p.id || !p.name) continue;
        if (p.cannotBeFrozen) {
          p.defaultBestBeforeDaysAfterFreezing = null;
          p.defaultBestBeforeDaysAfterThawing = null;
        }
        const existing = await this.productsRepository.findOne({ where: { id: p.id, householdId } });
        if (existing) {
          if (p.cannotBeFrozen) {
            existing.defaultBestBeforeDaysAfterFreezing = null;
            existing.defaultBestBeforeDaysAfterThawing = null;
          }
          // pictureFileNames is managed by dedicated picture upload/delete/reorder endpoints;
          // preserve server state so a queued offline product update cannot wipe uploaded photos.
          const { pictureFileNames: _ignoredPictures, ...productUpdates } = p;
          Object.assign(existing, productUpdates);
          await this.productsRepository.save(existing);
        } else {
          await this.productsRepository.save(this.productsRepository.create({ ...p, householdId }));
        }
      }
    }

    const rotatedProductIds = new Set<string>();
    if (changes.pictureRotations && this.productsService) {
      for (const rot of changes.pictureRotations) {
        if (!rot.productId || !rot.fileName || !rot.degrees) continue;
        try {
          await this.productsService.rotateProductPicture(
            rot.productId,
            householdId,
            rot.fileName,
            rot.degrees,
          );
          rotatedProductIds.add(rot.productId);
        } catch (err) {
          this.logger.warn(
            `Failed to rotate picture ${rot.fileName} for product ${rot.productId}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
    }

    if (changes.stock) {
      for (const s of changes.stock) {
        if (!s.id || !s.productId) continue;
        const existing = await this.stockRepository.findOne({ where: { id: s.id, householdId } });
        if (existing) {
          Object.assign(existing, s);
          await this.stockRepository.save(existing);
        } else {
          await this.stockRepository.save(this.stockRepository.create({ ...s, householdId }));
        }
      }
    }

    if (changes.stockHistory && this.stockHistoryRepository) {
      for (const h of changes.stockHistory) {
        if (!h.id || !h.productId || !h.action || !h.occurredAt) continue;
        const existing = await this.stockHistoryRepository.findOne({ where: { id: h.id, householdId } });
        if (existing) {
          Object.assign(existing, h, { householdId });
          await this.stockHistoryRepository.save(existing);
        } else {
          await this.stockHistoryRepository.save(
            this.stockHistoryRepository.create({
              ...h,
              householdId,
              userId: h.userId ?? currentUserId ?? null,
              details: h.details ?? {},
            }),
          );
        }
      }
    }

    if (changes.shoppingListItems) {
      for (const item of changes.shoppingListItems) {
        if (!item.id || !item.shoppingListId) continue;
        const existing = await this.shoppingItemsRepository.findOne({ where: { id: item.id, householdId } });
        if (existing) {
          Object.assign(existing, item);
          await this.shoppingItemsRepository.save(existing);
        } else {
          await this.shoppingItemsRepository.save(this.shoppingItemsRepository.create({ ...item, householdId }));
        }
      }
    }

    if (changes.shoppingLists) {
      for (const list of changes.shoppingLists) {
        if (!list.id) continue;
        const existing = await this.shoppingListsRepository.findOne({ where: { id: list.id, householdId } });
        if (existing) {
          Object.assign(existing, list);
          await this.shoppingListsRepository.save(existing);
        } else if (list.name) {
          await this.shoppingListsRepository.save(this.shoppingListsRepository.create({ ...list, householdId }));
        }
      }
    }

    if (changes.productRatings && this.productRatingsRepository) {
      for (const r of changes.productRatings) {
        const userId = currentUserId ?? r.userId;
        if (!r.productId || !userId) continue;
        const rating = r.rating ?? null;
        if (rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 5)) {
          continue;
        }
        const existing = await this.productRatingsRepository.findOne({
          where: { householdId, productId: r.productId, userId },
        });
        if (existing) {
          existing.rating = rating;
          await this.productRatingsRepository.save(existing);
        } else {
          await this.productRatingsRepository.save(
            this.productRatingsRepository.create({
              id: r.id,
              householdId,
              productId: r.productId,
              userId,
              rating,
            }),
          );
        }
      }
    }

    if (changes.mealPlanEntries && this.mealPlanRepository) {
      for (const entry of changes.mealPlanEntries) {
        if (!entry.id || !entry.date || !entry.mealSlot || !entry.productId) continue;
        const existing = await this.mealPlanRepository.findOne({ where: { id: entry.id, householdId } });
        if (existing) {
          Object.assign(existing, entry, { householdId });
          await this.mealPlanRepository.save(existing);
        } else {
          await this.mealPlanRepository.save(
            this.mealPlanRepository.create({
              ...entry,
              householdId,
              userId: entry.userId ?? currentUserId ?? null,
            }),
          );
        }
      }
    }

    if (changes.deletions && changes.deletions.length > 0) {
      for (const del of changes.deletions) {
        if (!del.entityId || !del.entityType) continue;
        const entityType = del.entityType;
        const id = del.entityId;
        if (entityType === 'stock' || entityType === 'stock_item') {
          await this.stockRepository.delete({ id, householdId });
        } else if (entityType === 'product') {
          const product = await this.productsRepository.findOne({ where: { id, householdId } });
          await this.productsRepository.delete({ id, householdId });
          if (product?.pictureFileNames && product.pictureFileNames.length > 0) {
            const uploadsDir = resolveUploadsDir();
            for (const fileName of product.pictureFileNames) {
              try {
                const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '');
                if (safeName) {
                  await unlink(join(uploadsDir, 'products', safeName));
                }
              } catch {
                // ignore missing file
              }
            }
          }
        } else if (entityType === 'shopping_item') {
          await this.shoppingItemsRepository.delete({ id, householdId });
        } else if (entityType === 'shopping_list') {
          await this.shoppingListsRepository.delete({ id, householdId });
        } else if (entityType === 'unit') {
          await this.unitsRepository.delete({ id, householdId });
        } else if (entityType === 'group') {
          await this.groupsRepository.delete({ id, householdId });
        } else if (entityType === 'location') {
          await this.locationsRepository.delete({ id, householdId });
        } else if (entityType === 'store') {
          await this.storesRepository.delete({ id, householdId });
        } else if (entityType === 'product_custom_field' && this.customFieldsRepository) {
          await this.customFieldsRepository.delete({ id, householdId });
        } else if (entityType === 'meal_plan_entry' && this.mealPlanRepository) {
          await this.mealPlanRepository.delete({ id, householdId });
        } else if (entityType === 'stock_history' && this.stockHistoryRepository) {
          await this.stockHistoryRepository.delete({ id, householdId });
        }
        await this.tombstonesRepository.save(
          this.tombstonesRepository.create({
            householdId,
            entityType: entityType === 'stock' ? 'stock_item' : entityType,
            entityId: id,
            deletedAt: new Date(),
          }),
        );
      }
    }

    // 2. Query Server Changes & Tombstones since lastSyncDate
    // SQLite DATETIME columns have 1-second precision (no milliseconds), so subtract 1s from
    // lastSyncDate to avoid missing rows updated within the same second as the previous sync.
    const effectiveSince = lastSyncDate ? new Date(lastSyncDate.getTime() - 1000) : null;
    const filter = (_entity?: string) => {
      if (!effectiveSince) return { householdId };
      return { householdId, updatedAt: MoreThan(effectiveSince) };
    };

    const rawServerProducts = await this.productsRepository.find({ where: filter('product') });
    for (const rotatedId of rotatedProductIds) {
      if (!rawServerProducts.some((p) => p.id === rotatedId)) {
        const rotatedProd = await this.productsRepository.findOne({ where: { id: rotatedId, householdId } });
        if (rotatedProd) {
          rawServerProducts.push(rotatedProd);
        }
      }
    }
    let serverProducts: Array<Product & { stores?: ProductStore[] }> = rawServerProducts;
    if (rawServerProducts.length > 0 && this.productStoresRepository) {
      const allProductStores = await this.productStoresRepository.find({ where: { householdId } });
      const storesByProduct = new Map<string, ProductStore[]>();
      for (const ps of allProductStores) {
        const list = storesByProduct.get(ps.productId) ?? [];
        list.push(ps);
        storesByProduct.set(ps.productId, list);
      }
      serverProducts = rawServerProducts.map((p) => Object.assign(p, { stores: storesByProduct.get(p.id) ?? [] }));
    }
    const serverRatings = this.productRatingsRepository
      ? await this.productRatingsRepository.find({ where: filter('product_rating') })
      : [];
    const serverStock = await this.stockRepository.find({ where: filter('stock') });
    const serverStockHistory = this.stockHistoryRepository
      ? await this.stockHistoryRepository.find({
          where: filter('stock_history'),
          order: { occurredAt: 'DESC' },
        })
      : [];
    const serverShoppingItems = await this.shoppingItemsRepository.find({ where: filter('shopping_item') });
    const serverShoppingLists = await this.shoppingListsRepository.find({
      where: filter('shopping_list'),
      order: { sortOrder: 'ASC', isDefault: 'DESC', name: 'ASC' },
    });
    const serverUnits = (await this.unitsRepository.find({ where: filter('unit') })).sort(compareByName);
    const serverGroups = (await this.groupsRepository.find({ where: filter('group') })).sort(compareByName);
    const serverLocations = (await this.locationsRepository.find({ where: filter('location') })).sort(compareByName);
    const serverStores = (await this.storesRepository.find({ where: filter('store') })).sort(compareByName);
    const serverCustomFields = this.customFieldsRepository
      ? (await this.customFieldsRepository.find({ where: filter('product_custom_field') })).sort(compareByNumericOrder)
      : [];
    const serverMealPlanEntries = this.mealPlanRepository
      ? await this.mealPlanRepository.find({
          where: filter('meal_plan_entry'),
          order: { date: 'ASC', sortOrder: 'ASC', createdAt: 'ASC' },
        })
      : [];

    const tombstones = lastSyncDate
      ? await this.tombstonesRepository.find({
          where: { householdId, deletedAt: MoreThan(lastSyncDate) },
        })
      : [];

    return {
      syncedAt: serverTime,
      syncEpoch: currentEpoch,
      fullReset: epochMismatch,
      serverChanges: {
        products: serverProducts,
        productRatings: serverRatings,
        stock: serverStock,
        stockHistory: serverStockHistory,
        shoppingListItems: serverShoppingItems,
        shoppingLists: serverShoppingLists,
        mealPlanEntries: serverMealPlanEntries,
        catalogs: {
          units: serverUnits,
          groups: serverGroups,
          locations: serverLocations,
          stores: serverStores,
          customFields: serverCustomFields,
        },
      },
      tombstones: tombstones.map((t) => ({
        entityType: t.entityType,
        entityId: t.entityId,
        deletedAt: t.deletedAt,
      })),
    };
  }
}
