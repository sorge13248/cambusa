import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { IsNull, MoreThan, Repository } from 'typeorm';
import { compareByName, compareByNumericOrder } from '../common/sorting.utils.js';
import { SyncPayloadDto, SyncResponseDto } from '../common/sync/sync.types.js';
import { readSyncEpoch } from './maintenance.service.js';
import { ProductsService } from './products.service.js';
import { resolveUploadsDir } from '../load-env.js';
import {
  DietPlan,
  DietPlanRule,
  FoodType,
  Location,
  MealPlanEntry,
  MealSet,
  Product,
  ProductCustomField,
  ProductGroup,
  ProductPicture,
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
    @Optional()
    @InjectRepository(ProductPicture)
    private readonly productPicturesRepository?: Repository<ProductPicture>,
    @Optional()
    @InjectRepository(FoodType)
    private readonly foodTypesRepository?: Repository<FoodType>,
    @Optional()
    @InjectRepository(DietPlan)
    private readonly dietPlansRepository?: Repository<DietPlan>,
    @Optional()
    @InjectRepository(DietPlanRule)
    private readonly dietPlanRulesRepository?: Repository<DietPlanRule>,
    @Optional()
    @InjectRepository(MealSet)
    private readonly mealSetsRepository?: Repository<MealSet>,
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

    const remappedFoodTypeIds = new Map<string, string>();
    if (changes.catalogs?.foodTypes && this.foodTypesRepository) {
      for (const ft of changes.catalogs.foodTypes) {
        if (!ft.id || !ft.name) continue;
        const rawKey = (ft.key || ft.name)
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_]+/g, '_')
          .replace(/^_+|_+$/g, '');
        const key = rawKey || `type_${ft.id.slice(0, 8)}`;
        const existingById = await this.foodTypesRepository.findOne({ where: { id: ft.id, householdId } });
        if (existingById) {
          const conflictingKey =
            existingById.key !== key
              ? await this.foodTypesRepository.findOne({ where: { key, householdId } })
              : null;
          Object.assign(existingById, ft, {
            householdId,
            key: conflictingKey && conflictingKey.id !== existingById.id ? existingById.key : key,
          });
          await this.foodTypesRepository.save(existingById);
        } else {
          const existingByKey = await this.foodTypesRepository.findOne({ where: { key, householdId } });
          if (existingByKey) {
            remappedFoodTypeIds.set(ft.id, existingByKey.id);
            await this.tombstonesRepository.save(
              this.tombstonesRepository.create({
                householdId,
                userId: null,
                entityType: 'food_type',
                entityId: ft.id,
                deletedAt: new Date(),
              }),
            );
          } else {
            await this.foodTypesRepository.save(
              this.foodTypesRepository.create({
                ...ft,
                key,
                color: ft.color || '#22c55e',
                sortOrder: ft.sortOrder ?? 0,
                householdId,
              }),
            );
          }
        }
      }
    }

    if (changes.products) {
      for (const p of changes.products) {
        if (!p.id || !p.name) continue;
        if (p.foodTypeId && remappedFoodTypeIds.has(p.foodTypeId)) {
          p.foodTypeId = remappedFoodTypeIds.get(p.foodTypeId)!;
        }
        if (p.foodTypeId && this.foodTypesRepository) {
          const validFt = await this.foodTypesRepository.findOne({
            where: { id: p.foodTypeId, householdId },
          });
          if (!validFt) {
            p.foodTypeId = null;
          }
        }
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
          const saved = await this.productsRepository.save(this.productsRepository.create({ ...p, householdId }));
          if (Array.isArray(saved.pictureFileNames) && saved.pictureFileNames.length > 0) {
            await this.ensureSyncedPictureMappings(saved.id, householdId, saved.pictureFileNames);
          }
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

    if (changes.mealSets && this.mealSetsRepository) {
      for (const ms of changes.mealSets) {
        if (!ms.id || !ms.name) continue;
        const normalizedProductIds = Array.isArray(ms.productIds)
          ? ms.productIds.filter((pid): pid is string => typeof pid === 'string' && pid.length > 0)
          : [];
        const existing = await this.mealSetsRepository.findOne({ where: { id: ms.id, householdId } });
        if (existing) {
          Object.assign(existing, ms, {
            householdId,
            productIds: normalizedProductIds,
          });
          await this.mealSetsRepository.save(existing);
        } else {
          await this.mealSetsRepository.save(
            this.mealSetsRepository.create({
              ...ms,
              householdId,
              productIds: normalizedProductIds,
            }),
          );
        }
      }
    }

    if (changes.dietPlans && this.dietPlansRepository && currentUserId) {
      for (const dp of changes.dietPlans) {
        if (!dp.id || !dp.name) continue;
        const anyExisting = await this.dietPlansRepository.findOne({ where: { id: dp.id } });
        if (anyExisting && (anyExisting.userId !== currentUserId || anyExisting.householdId !== householdId)) {
          continue;
        }
        let savedPlan: DietPlan;
        if (anyExisting) {
          Object.assign(anyExisting, dp, { householdId, userId: currentUserId });
          savedPlan = await this.dietPlansRepository.save(anyExisting);
        } else {
          savedPlan = await this.dietPlansRepository.save(
            this.dietPlansRepository.create({
              ...dp,
              householdId,
              userId: currentUserId,
              isActive: Boolean(dp.isActive),
            }),
          );
        }
        if (savedPlan.isActive) {
          const otherActivePlans = await this.dietPlansRepository.find({
            where: { householdId, userId: currentUserId, isActive: true },
          });
          for (const other of otherActivePlans) {
            if (other.id !== savedPlan.id) {
              other.isActive = false;
              await this.dietPlansRepository.save(other);
            }
          }
        }
      }
    }

    if (changes.dietPlanRules && this.dietPlanRulesRepository && this.dietPlansRepository && currentUserId) {
      const validPeriods = new Set(['day', 'week', 'month']);
      for (const rule of changes.dietPlanRules) {
        if (!rule.id || !rule.dietPlanId || !rule.foodTypeId || !rule.period) continue;
        if (!validPeriods.has(rule.period)) continue;
        const resolvedFoodTypeId = remappedFoodTypeIds.get(rule.foodTypeId) ?? rule.foodTypeId;
        const parentPlan = await this.dietPlansRepository.findOne({
          where: { id: rule.dietPlanId, householdId, userId: currentUserId },
        });
        if (!parentPlan) continue;
        if (this.foodTypesRepository) {
          const ft = await this.foodTypesRepository.findOne({
            where: { id: resolvedFoodTypeId, householdId },
          });
          if (!ft) continue;
        }
        const anyExisting = await this.dietPlanRulesRepository.findOne({ where: { id: rule.id } });
        if (anyExisting && (anyExisting.userId !== currentUserId || anyExisting.householdId !== householdId)) {
          continue;
        }
        if (anyExisting) {
          Object.assign(anyExisting, rule, {
            foodTypeId: resolvedFoodTypeId,
            householdId,
            userId: currentUserId,
          });
          await this.dietPlanRulesRepository.save(anyExisting);
        } else {
          await this.dietPlanRulesRepository.save(
            this.dietPlanRulesRepository.create({
              ...rule,
              foodTypeId: resolvedFoodTypeId,
              householdId,
              userId: currentUserId,
              minCount: rule.minCount ?? null,
              maxCount: rule.maxCount ?? null,
              notes: rule.notes ?? null,
              sortOrder: rule.sortOrder ?? 0,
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
        let tombstoneUserId: string | null = null;
        if (entityType === 'stock' || entityType === 'stock_item') {
          await this.stockRepository.delete({ id, householdId });
        } else if (entityType === 'product') {
          const product = await this.productsRepository.findOne({ where: { id, householdId } });
          await this.productsRepository.delete({ id, householdId });
          if (this.productPicturesRepository) {
            await this.productPicturesRepository.delete({ productId: id, householdId });
          }
          if (product?.pictureFileNames && product.pictureFileNames.length > 0) {
            for (const fileName of product.pictureFileNames) {
              await this.unlinkSyncedPictureIfUnreferenced(fileName, id);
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
        } else if (entityType === 'food_type' && this.foodTypesRepository) {
          const affectedProducts = await this.productsRepository.find({
            where: { householdId, foodTypeId: id },
          });
          for (const prod of affectedProducts) {
            prod.foodTypeId = null;
            await this.productsRepository.save(prod);
          }
          if (this.dietPlanRulesRepository) {
            const dependentRules = await this.dietPlanRulesRepository.find({
              where: { householdId, foodTypeId: id },
            });
            for (const depRule of dependentRules) {
              await this.tombstonesRepository.save(
                this.tombstonesRepository.create({
                  householdId,
                  userId: depRule.userId,
                  entityType: 'diet_plan_rule',
                  entityId: depRule.id,
                  deletedAt: new Date(),
                }),
              );
            }
          }
          await this.foodTypesRepository.delete({ id, householdId });
        } else if (entityType === 'diet_plan' && this.dietPlansRepository) {
          if (!currentUserId) continue;
          const existingPlan = await this.dietPlansRepository.findOne({
            where: { id, householdId, userId: currentUserId },
          });
          if (!existingPlan) continue;
          tombstoneUserId = currentUserId;
          if (this.dietPlanRulesRepository) {
            const childRules = await this.dietPlanRulesRepository.find({
              where: { dietPlanId: id, householdId, userId: currentUserId },
            });
            for (const cr of childRules) {
              await this.tombstonesRepository.save(
                this.tombstonesRepository.create({
                  householdId,
                  userId: currentUserId,
                  entityType: 'diet_plan_rule',
                  entityId: cr.id,
                  deletedAt: new Date(),
                }),
              );
            }
          }
          await this.dietPlansRepository.delete({ id, householdId, userId: currentUserId });
        } else if (entityType === 'diet_plan_rule' && this.dietPlanRulesRepository) {
          if (!currentUserId) continue;
          const existingRule = await this.dietPlanRulesRepository.findOne({
            where: { id, householdId, userId: currentUserId },
          });
          if (!existingRule) continue;
          tombstoneUserId = currentUserId;
          await this.dietPlanRulesRepository.delete({ id, householdId, userId: currentUserId });
        } else if (entityType === 'meal_plan_entry' && this.mealPlanRepository) {
          await this.mealPlanRepository.delete({ id, householdId });
        } else if (entityType === 'meal_set' && this.mealSetsRepository) {
          await this.mealSetsRepository.delete({ id, householdId });
        } else if (entityType === 'stock_history' && this.stockHistoryRepository) {
          await this.stockHistoryRepository.delete({ id, householdId });
        }
        await this.tombstonesRepository.save(
          this.tombstonesRepository.create({
            householdId,
            userId: tombstoneUserId,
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
    const serverFoodTypes = this.foodTypesRepository
      ? (await this.foodTypesRepository.find({ where: filter('food_type') })).sort(compareByNumericOrder)
      : [];
    const serverMealPlanEntries = this.mealPlanRepository
      ? await this.mealPlanRepository.find({
          where: filter('meal_plan_entry'),
          order: { date: 'ASC', sortOrder: 'ASC', createdAt: 'ASC' },
        })
      : [];
    const serverMealSets = this.mealSetsRepository
      ? (await this.mealSetsRepository.find({ where: filter('meal_set') })).sort(compareByName)
      : [];
    const userFilter = () => {
      if (!currentUserId) return null;
      if (!effectiveSince) return { householdId, userId: currentUserId };
      return { householdId, userId: currentUserId, updatedAt: MoreThan(effectiveSince) };
    };
    const uWhere = userFilter();
    const serverDietPlans =
      this.dietPlansRepository && uWhere
        ? await this.dietPlansRepository.find({
            where: uWhere,
            order: { createdAt: 'ASC' },
          })
        : [];
    const serverDietPlanRules =
      this.dietPlanRulesRepository && uWhere
        ? await this.dietPlanRulesRepository.find({
            where: uWhere,
            order: { sortOrder: 'ASC', createdAt: 'ASC' },
          })
        : [];

    const tombstones = lastSyncDate
      ? await this.tombstonesRepository.find({
          where: currentUserId
            ? [
                { householdId, userId: IsNull(), deletedAt: MoreThan(lastSyncDate) },
                { householdId, userId: currentUserId, deletedAt: MoreThan(lastSyncDate) },
              ]
            : { householdId, userId: IsNull(), deletedAt: MoreThan(lastSyncDate) },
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
        mealSets: serverMealSets,
        dietPlans: serverDietPlans,
        dietPlanRules: serverDietPlanRules,
        catalogs: {
          units: serverUnits,
          groups: serverGroups,
          locations: serverLocations,
          stores: serverStores,
          customFields: serverCustomFields,
          foodTypes: serverFoodTypes,
        },
      },
      tombstones: tombstones.map((t) => ({
        entityType: t.entityType,
        entityId: t.entityId,
        deletedAt: t.deletedAt,
      })),
    };
  }

  private async ensureSyncedPictureMappings(
    productId: string,
    householdId: string,
    fileNames: string[],
  ): Promise<void> {
    if (this.productsService) {
      await this.productsService.ensurePictureMappings(productId, householdId, fileNames);
      return;
    }
    if (!this.productPicturesRepository || fileNames.length === 0) return;

    const uniqueNames = [
      ...new Set(
        fileNames
          .map((fn) => (typeof fn === 'string' ? fn.replace(/[^a-zA-Z0-9._-]/g, '') : ''))
          .filter((fn) => fn.length > 0),
      ),
    ];
    if (uniqueNames.length === 0) return;

    const existing = await this.productPicturesRepository.find({ where: { productId } });
    const existingSet = new Set(existing.map((e) => e.fileName));
    const missing = uniqueNames.filter((fn) => !existingSet.has(fn));
    if (missing.length === 0) return;

    await this.productPicturesRepository.save(
      missing.map((fileName) =>
        this.productPicturesRepository!.create({ householdId, productId, fileName }),
      ),
    );
  }

  private async unlinkSyncedPictureIfUnreferenced(
    fileName: string,
    excludeProductId: string,
  ): Promise<void> {
    if (this.productsService) {
      await this.productsService.unlinkPictureIfUnreferenced(fileName, excludeProductId);
      return;
    }

    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '');
    if (!safeName) return;

    if (this.productPicturesRepository) {
      const refs = await this.productPicturesRepository.find({ where: { fileName: safeName } });
      if (refs.some((r) => r.productId !== excludeProductId)) {
        return;
      }
    }

    try {
      const uploadsDir = resolveUploadsDir();
      await unlink(join(uploadsDir, 'products', safeName));
    } catch {
      // ignore missing file
    }
  }
}
