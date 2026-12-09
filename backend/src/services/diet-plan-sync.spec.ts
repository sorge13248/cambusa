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

describe('DietPlan, DietPlanRule & Household FoodType Sync', () => {
  let dataSource: DataSource;
  let syncService: SyncService;
  let householdId: string;
  let otherHouseholdId: string;
  let aliceId: string;
  let bobId: string;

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
        SyncTombstone,
      ],
      synchronize: true,
      prepareDatabase: (db: { pragma: (sql: string) => unknown }) => {
        db.pragma('foreign_keys = ON');
      },
    });
    await dataSource.initialize();

    const userRepo = dataSource.getRepository(User);
    const hhRepo = dataSource.getRepository(Household);

    const alice = await userRepo.save(
      userRepo.create({ subject: 'sub-alice', email: 'alice@test.local', displayName: 'Alice' }),
    );
    const bob = await userRepo.save(
      userRepo.create({ subject: 'sub-bob', email: 'bob@test.local', displayName: 'Bob' }),
    );
    aliceId = alice.id;
    bobId = bob.id;

    const hh1 = await hhRepo.save(hhRepo.create({ name: 'Shared Home', ownerId: aliceId }));
    const hh2 = await hhRepo.save(hhRepo.create({ name: 'Beach House', ownerId: aliceId }));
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
    );
  });

  it('syncs household FoodTypes and Product.foodTypeId while keeping DietPlans & Rules strictly per-user', async () => {
    const ftVegId = '11111111-1111-4111-8111-111111111111';
    const ftFishId = '22222222-2222-4222-8222-222222222222';
    const prodSalmonId = '33333333-3333-4333-8333-333333333333';
    const alicePlanId = '44444444-4444-4444-8444-444444444444';
    const aliceRuleId = '55555555-5555-4555-8555-555555555555';
    const bobPlanId = '66666666-6666-4666-8666-666666666666';
    const bobRuleId = '77777777-7777-4777-8777-777777777777';

    // Alice creates household food types, assigns Salmon -> Fish, and creates her personal Mediterranean plan
    const aliceRes = await syncService.sync(
      householdId,
      {
        lastSyncAt: null,
        changes: {
          catalogs: {
            foodTypes: [
              { id: ftVegId, key: 'vegetables', name: 'Vegetables', color: '#22c55e', sortOrder: 0 },
              { id: ftFishId, key: 'fish_seafood', name: 'Fish & Seafood', color: '#06b6d4', sortOrder: 1 },
            ],
          },
          products: [
            {
              id: prodSalmonId,
              name: 'Atlantic Salmon',
              foodTypeId: ftFishId,
            },
          ],
          dietPlans: [
            {
              id: alicePlanId,
              name: 'Mediterranean Diet',
              templateKey: 'mediterranean',
              isActive: true,
            },
          ],
          dietPlanRules: [
            {
              id: aliceRuleId,
              dietPlanId: alicePlanId,
              foodTypeId: ftFishId,
              period: 'week',
              minCount: 2,
              maxCount: 4,
              notes: 'Favor oily fish',
              sortOrder: 0,
            },
          ],
        },
      },
      aliceId,
    );

    expect(aliceRes.serverChanges.catalogs.foodTypes).toHaveLength(2);
    expect(aliceRes.serverChanges.products[0].foodTypeId).toBe(ftFishId);
    expect(aliceRes.serverChanges.dietPlans).toHaveLength(1);
    expect(aliceRes.serverChanges.dietPlans?.[0].name).toBe('Mediterranean Diet');
    expect(aliceRes.serverChanges.dietPlanRules).toHaveLength(1);

    // Bob syncs the same household: sees shared FoodTypes and Salmon's foodTypeId,
    // but sees ZERO of Alice's DietPlans or DietPlanRules
    const bobInitial = await syncService.sync(householdId, { lastSyncAt: null }, bobId);
    expect(bobInitial.serverChanges.catalogs.foodTypes).toHaveLength(2);
    expect(bobInitial.serverChanges.products[0].foodTypeId).toBe(ftFishId);
    expect(bobInitial.serverChanges.dietPlans).toHaveLength(0);
    expect(bobInitial.serverChanges.dietPlanRules).toHaveLength(0);

    // Bob creates his own High-Protein plan (and offline-imports a duplicate 'fish_seafood' key with different UUID)
    const offlineDupFishId = '88888888-8888-4888-8888-888888888888';
    const bobRes = await syncService.sync(
      householdId,
      {
        lastSyncAt: null,
        changes: {
          catalogs: {
            foodTypes: [{ id: offlineDupFishId, key: 'fish_seafood', name: 'Fish & Seafood', color: '#06b6d4' }],
          },
          dietPlans: [{ id: bobPlanId, name: 'High-Protein Plan', isActive: true }],
          dietPlanRules: [
            {
              id: bobRuleId,
              dietPlanId: bobPlanId,
              foodTypeId: offlineDupFishId,
              period: 'week',
              minCount: 4,
              maxCount: null,
            },
          ],
        },
      },
      bobId,
    );

    // Duplicate foodType key is converged onto existing ftFishId and rule remapped cleanly
    expect(bobRes.serverChanges.catalogs.foodTypes).toHaveLength(2);
    expect(bobRes.serverChanges.dietPlans).toHaveLength(1);
    expect(bobRes.serverChanges.dietPlans?.[0].id).toBe(bobPlanId);
    expect(bobRes.serverChanges.dietPlanRules?.[0].foodTypeId).toBe(ftFishId);

    // Alice's active plan remains untouched and active
    const aliceCheck = await syncService.sync(householdId, { lastSyncAt: null }, aliceId);
    expect(aliceCheck.serverChanges.dietPlans).toHaveLength(1);
    expect(aliceCheck.serverChanges.dietPlans?.[0].isActive).toBe(true);
    expect(aliceCheck.serverChanges.dietPlans?.[0].id).toBe(alicePlanId);

    // Other household has zero leakage
    const otherHhCheck = await syncService.sync(otherHouseholdId, { lastSyncAt: null }, aliceId);
    expect(otherHhCheck.serverChanges.catalogs.foodTypes).toHaveLength(0);
    expect(otherHhCheck.serverChanges.dietPlans).toHaveLength(0);
  });

  it('enforces at most one active DietPlan per user and isolates user-scoped tombstones', async () => {
    const ftId = '11111111-1111-4111-8111-111111111111';
    const plan1Id = '44444444-4444-4444-8444-444444444441';
    const plan2Id = '44444444-4444-4444-8444-444444444442';
    const rule1Id = '55555555-5555-4555-8555-555555555551';

    const firstSync = await syncService.sync(
      householdId,
      {
        lastSyncAt: null,
        changes: {
          catalogs: { foodTypes: [{ id: ftId, key: 'vegetables', name: 'Vegetables' }] },
          dietPlans: [{ id: plan1Id, name: 'Plan 1', isActive: true }],
          dietPlanRules: [{ id: rule1Id, dietPlanId: plan1Id, foodTypeId: ftId, period: 'day', minCount: 3 }],
        },
      },
      aliceId,
    );

    // Activate Plan 2 -> Plan 1 must automatically become isActive: false
    const secondSync = await syncService.sync(
      householdId,
      {
        lastSyncAt: null,
        changes: {
          dietPlans: [{ id: plan2Id, name: 'Plan 2', isActive: true }],
        },
      },
      aliceId,
    );

    const plans = secondSync.serverChanges.dietPlans ?? [];
    expect(plans).toHaveLength(2);
    expect(plans.find((p) => p.id === plan1Id)?.isActive).toBe(false);
    expect(plans.find((p) => p.id === plan2Id)?.isActive).toBe(true);

    // Bob cannot delete Alice's plan
    await syncService.sync(
      householdId,
      {
        lastSyncAt: firstSync.syncedAt,
        changes: {
          deletions: [{ entityType: 'diet_plan', entityId: plan1Id }],
        },
      },
      bobId,
    );
    const stillThere = await syncService.sync(householdId, { lastSyncAt: null }, aliceId);
    expect(stillThere.serverChanges.dietPlans).toHaveLength(2);

    // Alice deletes Plan 1 -> emits user-scoped tombstones for plan1 AND child rule1
    const beforeDelete = new Date(Date.now() - 2000).toISOString();
    const afterAliceDelete = await syncService.sync(
      householdId,
      {
        lastSyncAt: beforeDelete,
        changes: {
          deletions: [{ entityType: 'diet_plan', entityId: plan1Id }],
        },
      },
      aliceId,
    );

    expect(afterAliceDelete.tombstones.some((t) => t.entityType === 'diet_plan' && t.entityId === plan1Id)).toBe(true);
    expect(afterAliceDelete.tombstones.some((t) => t.entityType === 'diet_plan_rule' && t.entityId === rule1Id)).toBe(
      true,
    );

    // Bob does NOT receive Alice's private diet_plan tombstones
    const bobDelta = await syncService.sync(householdId, { lastSyncAt: beforeDelete }, bobId);
    expect(bobDelta.tombstones.some((t) => t.entityId === plan1Id)).toBe(false);
  });

  it('persists consumerUserIds on MealPlanEntry during sync', async () => {
    const prodId = '33333333-3333-4333-8333-333333333333';
    const entryId = '99999999-9999-4999-8999-999999999999';

    const res = await syncService.sync(
      householdId,
      {
        lastSyncAt: null,
        changes: {
          products: [{ id: prodId, name: 'Greek Yogurt' }],
          mealPlanEntries: [
            {
              id: entryId,
              date: '2026-12-09',
              mealSlot: 'breakfast',
              productId: prodId,
              consumerUserIds: [aliceId],
              sortOrder: 0,
            },
          ],
        },
      },
      aliceId,
    );

    expect(res.serverChanges.mealPlanEntries).toHaveLength(1);
    expect(res.serverChanges.mealPlanEntries?.[0].consumerUserIds).toEqual([aliceId]);
  });
});
