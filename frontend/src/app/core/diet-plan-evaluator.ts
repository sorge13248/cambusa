import { DietPlanRule, DietRulePeriod, FoodType, MealPlanEntry, Product } from './models.js';

export interface EffectiveProductFoodType {
  foodType: FoodType;
  inheritedFromProduct: { id: string; name: string } | null;
}

export type DietRuleStatus = 'met' | 'under' | 'over';

export interface DietRuleProgress {
  rule: DietPlanRule;
  foodType: FoodType;
  period: DietRulePeriod;
  currentCount: number;
  minCount: number | null;
  maxCount: number | null;
  status: DietRuleStatus;
  deficit: number;
  excess: number;
  progressPercent: number;
  targetLabel: string;
}

export interface DayDietBalanceSummary {
  date: string;
  totalDailyRules: number;
  metDailyRules: number;
  underDailyRules: number;
  overDailyRules: number;
}

export function resolveEffectiveProductFoodTypeMap(
  products: Product[],
  foodTypes: FoodType[],
): Map<string, EffectiveProductFoodType> {
  const prodById = new Map(products.map((p) => [p.id, p]));
  const ftById = new Map(foodTypes.map((ft) => [ft.id, ft]));
  const resolved = new Map<string, EffectiveProductFoodType>();

  for (const product of products) {
    if (product.foodTypeId && ftById.has(product.foodTypeId)) {
      resolved.set(product.id, {
        foodType: ftById.get(product.foodTypeId)!,
        inheritedFromProduct: null,
      });
      continue;
    }

    const visited = new Set<string>([product.id]);
    let cursorId = product.parentProductId;
    while (cursorId && !visited.has(cursorId)) {
      visited.add(cursorId);
      const parent = prodById.get(cursorId);
      if (!parent) break;
      if (parent.foodTypeId && ftById.has(parent.foodTypeId)) {
        resolved.set(product.id, {
          foodType: ftById.get(parent.foodTypeId)!,
          inheritedFromProduct: { id: parent.id, name: parent.name },
        });
        break;
      }
      cursorId = parent.parentProductId;
    }
  }

  return resolved;
}

export function isEntryForUser(entry: MealPlanEntry, userId: string | null | undefined): boolean {
  if (!entry.consumerUserIds || entry.consumerUserIds.length === 0) {
    return true;
  }
  if (!userId) {
    return true;
  }
  return entry.consumerUserIds.includes(userId);
}

export function getIsoWeekBounds(isoDate: string): { startDate: string; endDate: string } {
  const [y, m, d] = isoDate.split('-').map(Number);
  const ref = new Date(y, (m || 1) - 1, d || 1);
  const dayOfWeek = ref.getDay(); // 0 = Sun, 1 = Mon ... 6 = Sat
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() + diffToMonday);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  return {
    startDate: formatLocalIsoDate(monday),
    endDate: formatLocalIsoDate(sunday),
  };
}

function formatLocalIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatRuleTargetLabel(
  minCount: number | null,
  maxCount: number | null,
  period: DietRulePeriod,
): string {
  const suffix = period === 'day' ? '/ day' : period === 'week' ? '/ week' : '/ month';
  if (minCount !== null && maxCount !== null) {
    if (minCount === maxCount) {
      return `${minCount} ${suffix}`;
    }
    return `${minCount}–${maxCount} ${suffix}`;
  }
  if (minCount !== null) {
    return `≥ ${minCount} ${suffix}`;
  }
  if (maxCount !== null) {
    return `≤ ${maxCount} ${suffix}`;
  }
  return suffix;
}

export function evaluateDietPlanProgress(params: {
  entries: MealPlanEntry[];
  products: Product[];
  foodTypes: FoodType[];
  rules: DietPlanRule[];
  referenceDate: string; // YYYY-MM-DD
  userId?: string | null;
}): DietRuleProgress[] {
  const { entries, products, foodTypes, rules, referenceDate, userId } = params;
  const ftById = new Map(foodTypes.map((ft) => [ft.id, ft]));
  const effectiveFoodTypes = resolveEffectiveProductFoodTypeMap(products, foodTypes);
  const { startDate: weekStart, endDate: weekEnd } = getIsoWeekBounds(referenceDate);
  const monthPrefix = referenceDate.slice(0, 7); // YYYY-MM

  const dayCounts = new Map<string, number>();
  const weekCounts = new Map<string, number>();
  const monthCounts = new Map<string, number>();

  for (const entry of entries) {
    if (!isEntryForUser(entry, userId)) continue;
    const eff = effectiveFoodTypes.get(entry.productId);
    if (!eff) continue;
    const ftId = eff.foodType.id;

    if (entry.date === referenceDate) {
      dayCounts.set(ftId, (dayCounts.get(ftId) ?? 0) + 1);
    }
    if (entry.date >= weekStart && entry.date <= weekEnd) {
      weekCounts.set(ftId, (weekCounts.get(ftId) ?? 0) + 1);
    }
    if (entry.date.startsWith(monthPrefix)) {
      monthCounts.set(ftId, (monthCounts.get(ftId) ?? 0) + 1);
    }
  }

  const sortedRules = [...rules].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  const results: DietRuleProgress[] = [];

  for (const rule of sortedRules) {
    const foodType = ftById.get(rule.foodTypeId);
    if (!foodType) continue;

    const currentCount =
      rule.period === 'day'
        ? (dayCounts.get(foodType.id) ?? 0)
        : rule.period === 'week'
          ? (weekCounts.get(foodType.id) ?? 0)
          : (monthCounts.get(foodType.id) ?? 0);

    const minCount = rule.minCount;
    const maxCount = rule.maxCount;

    let status: DietRuleStatus = 'met';
    let deficit = 0;
    let excess = 0;

    if (maxCount !== null && currentCount > maxCount) {
      status = 'over';
      excess = currentCount - maxCount;
    } else if (minCount !== null && currentCount < minCount) {
      status = 'under';
      deficit = minCount - currentCount;
    }

    let progressPercent = 100;
    if (minCount !== null && minCount > 0) {
      progressPercent = Math.min(100, Math.round((currentCount / minCount) * 100));
    } else if (maxCount !== null && maxCount > 0) {
      progressPercent = Math.min(100, Math.round((currentCount / maxCount) * 100));
    } else if (maxCount === 0) {
      progressPercent = currentCount === 0 ? 0 : 100;
    }

    results.push({
      rule,
      foodType,
      period: rule.period,
      currentCount,
      minCount,
      maxCount,
      status,
      deficit,
      excess,
      progressPercent,
      targetLabel: formatRuleTargetLabel(minCount, maxCount, rule.period),
    });
  }

  return results;
}

export function evaluateWeekDailyBalances(params: {
  dates: string[];
  entries: MealPlanEntry[];
  products: Product[];
  foodTypes: FoodType[];
  rules: DietPlanRule[];
  userId?: string | null;
}): Map<string, DayDietBalanceSummary> {
  const dailyRules = params.rules.filter((r) => r.period === 'day');
  const map = new Map<string, DayDietBalanceSummary>();
  if (dailyRules.length === 0) {
    return map;
  }

  for (const date of params.dates) {
    const progress = evaluateDietPlanProgress({
      entries: params.entries,
      products: params.products,
      foodTypes: params.foodTypes,
      rules: dailyRules,
      referenceDate: date,
      userId: params.userId,
    });
    map.set(date, {
      date,
      totalDailyRules: progress.length,
      metDailyRules: progress.filter((p) => p.status === 'met').length,
      underDailyRules: progress.filter((p) => p.status === 'under').length,
      overDailyRules: progress.filter((p) => p.status === 'over').length,
    });
  }

  return map;
}

export function computeProductDietSignals(progress: DietRuleProgress[]): {
  recommendedFoodTypeIds: string[];
  exceededFoodTypeIds: string[];
} {
  const exceededSet = new Set<string>();
  const deficitByFoodType = new Map<string, number>();

  for (const p of progress) {
    if (p.maxCount !== null && p.currentCount >= p.maxCount) {
      exceededSet.add(p.foodType.id);
    }
  }

  for (const p of progress) {
    if (p.status === 'under' && !exceededSet.has(p.foodType.id)) {
      const weight = p.period === 'day' ? p.deficit * 3 : p.period === 'week' ? p.deficit * 2 : p.deficit;
      deficitByFoodType.set(p.foodType.id, (deficitByFoodType.get(p.foodType.id) ?? 0) + weight);
    }
  }

  const recommendedFoodTypeIds = Array.from(deficitByFoodType.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([ftId]) => ftId);

  return {
    recommendedFoodTypeIds,
    exceededFoodTypeIds: Array.from(exceededSet),
  };
}
