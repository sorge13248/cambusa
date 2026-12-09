import { describe, expect, it } from 'vitest';
import { serializeDietPlanToJson, validateDietPlanJson } from './diet-plan-schema.js';
import {
  BUILT_IN_DIET_PLAN_TEMPLATES,
  MEDITERRANEAN_DIET_TEMPLATE,
} from './diet-plan-templates.js';
import {
  computeProductDietSignals,
  evaluateDietPlanProgress,
  evaluateWeekDailyBalances,
  resolveEffectiveProductFoodTypeMap,
} from './diet-plan-evaluator.js';
import { DietPlanRule, FoodType, MealPlanEntry, Product } from './models.js';

function makeProduct(overrides: Partial<Product> & { id: string; name: string }): Product {
  return {
    householdId: 'h1',
    description: null,
    barcodes: [],
    pictureFileNames: [],
    cannotBeFrozen: false,
    openLocationId: null,
    moveOnOpen: false,
    defaultStoreId: null,
    dueType: 'best_before',
    defaultBestBeforeDays: 0,
    defaultBestBeforeDaysAfterOpen: null,
    defaultBestBeforeDaysAfterFreezing: null,
    defaultBestBeforeDaysAfterThawing: null,
    minStockAmount: 0,
    treatOpenedAsOutOfStock: false,
    productGroupId: null,
    foodTypeId: null,
    defaultLocationId: null,
    quStockId: null,
    quPurchaseId: null,
    quFactor: 1,
    yukaScore: null,
    tastesGood: null,
    parentProductId: null,
    active: true,
    ...overrides,
  };
}

describe('Diet Plan JSON Schema & Built-in Templates', () => {
  it('validates all built-in templates including Fondazione Veronesi Mediterranean Diet', () => {
    expect(BUILT_IN_DIET_PLAN_TEMPLATES.length).toBeGreaterThanOrEqual(4);
    for (const tpl of BUILT_IN_DIET_PLAN_TEMPLATES) {
      const res = validateDietPlanJson(tpl);
      expect(res.ok).toBe(true);
    }

    expect(MEDITERRANEAN_DIET_TEMPLATE.sourceUrl).toContain('fondazioneveronesi.it');
    const vegRule = MEDITERRANEAN_DIET_TEMPLATE.rules.find((r) => r.foodTypeKey === 'vegetables');
    const fruitRule = MEDITERRANEAN_DIET_TEMPLATE.rules.find((r) => r.foodTypeKey === 'fruits');
    const fishRule = MEDITERRANEAN_DIET_TEMPLATE.rules.find((r) => r.foodTypeKey === 'fish_seafood');
    const redMeatRule = MEDITERRANEAN_DIET_TEMPLATE.rules.find((r) => r.foodTypeKey === 'red_meat');
    expect(vegRule?.period).toBe('day');
    expect(vegRule?.minCount).toBe(3);
    expect(fruitRule?.minCount).toBe(2);
    expect(fishRule?.period).toBe('week');
    expect(fishRule?.minCount).toBe(2);
    expect(redMeatRule?.maxCount).toBe(2);
  });

  it('rejects malformed diet plan JSON with descriptive errors', () => {
    const res = validateDietPlanJson({
      schemaVersion: 2,
      name: '',
      foodTypes: [],
      rules: [{ foodTypeKey: 'missing', period: 'year', minCount: null, maxCount: null }],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.length).toBeGreaterThanOrEqual(4);
    }
  });

  it('round-trips export and validation cleanly', () => {
    const foodTypes: FoodType[] = [
      { id: 'ft1', householdId: 'h1', key: 'vegetables', name: 'Vegetables', color: '#22c55e', sortOrder: 1 },
      { id: 'ft2', householdId: 'h1', key: 'red_meat', name: 'Red Meat', color: '#ef4444', sortOrder: 2 },
    ];
    const rules: DietPlanRule[] = [
      {
        id: 'r1',
        householdId: 'h1',
        userId: 'u1',
        dietPlanId: 'p1',
        foodTypeId: 'ft1',
        period: 'day',
        minCount: 3,
        maxCount: null,
        notes: 'Eat greens',
        sortOrder: 1,
      },
      {
        id: 'r2',
        householdId: 'h1',
        userId: 'u1',
        dietPlanId: 'p1',
        foodTypeId: 'ft2',
        period: 'week',
        minCount: null,
        maxCount: 2,
        notes: null,
        sortOrder: 2,
      },
    ];

    const exported = serializeDietPlanToJson(
      { name: 'Custom Plan', description: 'My personal plan', templateKey: 'custom', sourceUrl: null },
      rules,
      foodTypes,
    );
    const validated = validateDietPlanJson(exported);
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.data.name).toBe('Custom Plan');
      expect(validated.data.rules).toHaveLength(2);
      expect(validated.data.foodTypes).toHaveLength(2);
    }
  });
});

describe('Diet Plan Evaluator & Parent Hierarchy Inheritance', () => {
  const foodTypes: FoodType[] = [
    { id: 'ft-veg', householdId: 'h1', key: 'vegetables', name: 'Vegetables', color: '#22c55e', sortOrder: 1 },
    { id: 'ft-fish', householdId: 'h1', key: 'fish_seafood', name: 'Fish & Seafood', color: '#06b6d4', sortOrder: 2 },
    { id: 'ft-sweet', householdId: 'h1', key: 'sweets_sugars', name: 'Sweets', color: '#ec4899', sortOrder: 3 },
  ];

  it('inherits foodTypeId from ancestor products with cycle protection and respects child overrides', () => {
    const products: Product[] = [
      makeProduct({ id: 'p-fish', name: 'Fish', foodTypeId: 'ft-fish' }),
      makeProduct({ id: 'p-salmon', name: 'Salmon', parentProductId: 'p-fish' }),
      makeProduct({ id: 'p-smoked', name: 'Smoked Salmon', parentProductId: 'p-salmon' }),
      makeProduct({ id: 'p-cycle-a', name: 'Cycle A', parentProductId: 'p-cycle-b' }),
      makeProduct({ id: 'p-cycle-b', name: 'Cycle B', parentProductId: 'p-cycle-a' }),
    ];

    const resolved = resolveEffectiveProductFoodTypeMap(products, foodTypes);
    expect(resolved.get('p-fish')?.inheritedFromProduct).toBeNull();
    expect(resolved.get('p-smoked')?.foodType.id).toBe('ft-fish');
    expect(resolved.get('p-smoked')?.inheritedFromProduct?.name).toBe('Fish');
    expect(resolved.has('p-cycle-a')).toBe(false);
  });

  it('evaluates daily, weekly, and monthly rules for a specific user (filtering consumerUserIds)', () => {
    const products: Product[] = [
      makeProduct({ id: 'p-broccoli', name: 'Broccoli', foodTypeId: 'ft-veg' }),
      makeProduct({ id: 'p-salmon', name: 'Salmon', foodTypeId: 'ft-fish' }),
      makeProduct({ id: 'p-cake', name: 'Cake', foodTypeId: 'ft-sweet' }),
    ];

    const rules: DietPlanRule[] = [
      {
        id: 'r-veg',
        householdId: 'h1',
        userId: 'alice',
        dietPlanId: 'dp1',
        foodTypeId: 'ft-veg',
        period: 'day',
        minCount: 2,
        maxCount: null,
        notes: null,
        sortOrder: 1,
      },
      {
        id: 'r-fish',
        householdId: 'h1',
        userId: 'alice',
        dietPlanId: 'dp1',
        foodTypeId: 'ft-fish',
        period: 'week',
        minCount: 2,
        maxCount: 4,
        notes: null,
        sortOrder: 2,
      },
      {
        id: 'r-sweet',
        householdId: 'h1',
        userId: 'alice',
        dietPlanId: 'dp1',
        foodTypeId: 'ft-sweet',
        period: 'week',
        minCount: null,
        maxCount: 1,
        notes: null,
        sortOrder: 3,
      },
    ];

    // 2026-12-09 is a Wednesday (week Mon 2026-12-07 .. Sun 2026-12-13)
    const entries: MealPlanEntry[] = [
      // Shared lunch broccoli (counts for Alice)
      { id: 'e1', householdId: 'h1', date: '2026-12-09', mealSlot: 'lunch', productId: 'p-broccoli', userId: 'bob', consumerUserIds: null, sortOrder: 0 },
      // Bob-only cake (does NOT count for Alice)
      { id: 'e2', householdId: 'h1', date: '2026-12-08', mealSlot: 'afternoon_snack', productId: 'p-cake', userId: 'bob', consumerUserIds: ['bob'], sortOrder: 0 },
      // Alice-specific cakes (2 cakes -> exceeds maxCount 1!)
      { id: 'e3', householdId: 'h1', date: '2026-12-08', mealSlot: 'dinner', productId: 'p-cake', userId: 'alice', consumerUserIds: ['alice'], sortOrder: 0 },
      { id: 'e4', householdId: 'h1', date: '2026-12-09', mealSlot: 'dinner', productId: 'p-cake', userId: 'alice', consumerUserIds: ['alice'], sortOrder: 1 },
      // Shared salmon twice this week -> meets 2..4/week
      { id: 'e5', householdId: 'h1', date: '2026-12-07', mealSlot: 'dinner', productId: 'p-salmon', userId: 'alice', consumerUserIds: null, sortOrder: 0 },
      { id: 'e6', householdId: 'h1', date: '2026-12-10', mealSlot: 'dinner', productId: 'p-salmon', userId: 'alice', consumerUserIds: null, sortOrder: 0 },
    ];

    const progress = evaluateDietPlanProgress({
      entries,
      products,
      foodTypes,
      rules,
      referenceDate: '2026-12-09',
      userId: 'alice',
    });

    const vegProg = progress.find((p) => p.foodType.id === 'ft-veg')!;
    const fishProg = progress.find((p) => p.foodType.id === 'ft-fish')!;
    const sweetProg = progress.find((p) => p.foodType.id === 'ft-sweet')!;

    expect(vegProg.currentCount).toBe(1);
    expect(vegProg.status).toBe('under');
    expect(vegProg.deficit).toBe(1);

    expect(fishProg.currentCount).toBe(2);
    expect(fishProg.status).toBe('met');

    expect(sweetProg.currentCount).toBe(2);
    expect(sweetProg.status).toBe('over');
    expect(sweetProg.excess).toBe(1);

    const signals = computeProductDietSignals(progress);
    expect(signals.recommendedFoodTypeIds).toEqual(['ft-veg']);
    expect(signals.exceededFoodTypeIds).toEqual(['ft-sweet']);

    const weekBalances = evaluateWeekDailyBalances({
      dates: ['2026-12-09'],
      entries,
      products,
      foodTypes,
      rules,
      userId: 'alice',
    });
    expect(weekBalances.get('2026-12-09')?.underDailyRules).toBe(1);
  });
});
