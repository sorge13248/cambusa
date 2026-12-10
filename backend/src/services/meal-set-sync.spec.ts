import { beforeEach, describe, expect, it } from 'vitest';
import { DataSource } from 'typeorm';
import {
  Aisle,
  DietPlan,
  DietPlanRule,
  FoodType,
  Household,
  HouseholdInvitation,
  HouseholdMember,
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
  SavedFilter,
  ShoppingList,
  ShoppingListItem,
  StockHistory,
  StockItem,
  Store,
  SyncTombstone,
  User,
} from '../entities/index.js';
import { SyncService } from './sync.service.js';

describe('MealSet Sync', () => {
  let dataSource: DataSource;
  let syncService: SyncService;
  let householdId: string;
  let otherHouseholdId: string;

  beforeEach(async () => {
    dataSource = new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [
        User,
        Household,
        HouseholdMember,
        HouseholdInvitation,
        QuantityUnit,
        ProductGroup,
        FoodType,
        DietPlan,
        DietPlanRule,
        Location,
        Store,
        Aisle,
        Product,
        ProductCustomField,
        ProductPicture,
        ProductRating,
        ProductStore,
        StockHistory,
        StockItem,
        ShoppingList,
        ShoppingListItem,
        SavedFilter,
        MealPlanEntry,
        MealSet,
        SyncTombstone,
      ],
      synchronize: true,
    });
    await dataSource.initialize();

    const userRepo = dataSource.getRepository(User);
    const owner = await userRepo.save(
      userRepo.create({ email: 'owner@example.com', displayName: 'Owner', subject: 'sub-owner' }),
    );
    const hhRepo = dataSource.getRepository(Household);
    const hh1 = await hhRepo.save(hhRepo.create({ name: 'Home 1', ownerId: owner.id }));
    const hh2 = await hhRepo.save(hhRepo.create({ name: 'Home 2', ownerId: owner.id }));
    householdId = hh1.id;
    otherHouseholdId = hh2.id;

    syncService = new SyncService(
      dataSource.getRepository(Product),
      dataSource.getRepository(StockItem),
      dataSource.getRepository(ShoppingListItem),
      dataSource.getRepository(ShoppingList),
      dataSource.getRepository(QuantityUnit),
      dataSource.getRepository(ProductGroup),
      dataSource.getRepository(Location),
      dataSource.getRepository(Store),
      dataSource.getRepository(SyncTombstone),
      dataSource.getRepository(ProductRating),
      dataSource.getRepository(MealPlanEntry),
      dataSource.getRepository(ProductCustomField),
      dataSource.getRepository(ProductStore),
      undefined,
      dataSource.getRepository(StockHistory),
      dataSource.getRepository(ProductPicture),
      dataSource.getRepository(FoodType),
      dataSource.getRepository(DietPlan),
      dataSource.getRepository(DietPlanRule),
      dataSource.getRepository(MealSet),
    );
  });

  it('upserts meal sets scoped by householdId and emits tombstones on delete', async () => {
    const createRes = await syncService.sync(householdId, {
      lastSyncAt: null,
      changes: {
        mealSets: [
          {
            id: '11111111-1111-4111-8111-111111111111',
            name: 'Standard Breakfast',
            productIds: ['prod-1', 'prod-2'],
          },
        ],
      },
    });

    expect(createRes.serverChanges.mealSets?.length).toBe(1);
    expect(createRes.serverChanges.mealSets?.[0].name).toBe('Standard Breakfast');
    expect(createRes.serverChanges.mealSets?.[0].productIds).toEqual(['prod-1', 'prod-2']);

    // Other household should not see householdId's meal set
    const otherRes = await syncService.sync(otherHouseholdId, { lastSyncAt: null });
    expect(otherRes.serverChanges.mealSets?.length).toBe(0);

    // Delete meal set and verify tombstone
    const beforeDelete = new Date(Date.now() - 1000).toISOString();
    await syncService.sync(householdId, {
      lastSyncAt: beforeDelete,
      changes: {
        deletions: [{ entityType: 'meal_set', entityId: '11111111-1111-4111-8111-111111111111' }],
      },
    });

    const afterDeleteRes = await syncService.sync(householdId, { lastSyncAt: beforeDelete });
    expect(afterDeleteRes.serverChanges.mealSets?.length).toBe(0);
    expect(
      afterDeleteRes.tombstones.some(
        (t) => t.entityType === 'meal_set' && t.entityId === '11111111-1111-4111-8111-111111111111',
      ),
    ).toBe(true);
  });
});
