import {
  DietPlan,
  DietPlanJsonFoodTypeV1,
  DietPlanJsonRuleV1,
  DietPlanJsonV1,
  DietPlanRule,
  DietRulePeriod,
  FoodType,
} from './models.js';

export const DIET_PLAN_SCHEMA_URI = 'https://cambusa.app/schemas/diet-plan-v1.json';
export const DIET_PLAN_SCHEMA_VERSION = 1 as const;

const VALID_PERIODS = new Set<DietRulePeriod>(['day', 'week', 'month']);
const HEX_COLOR_REGEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function normalizeFoodTypeKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
}

export type DietPlanValidationResult =
  | { ok: true; data: DietPlanJsonV1 }
  | { ok: false; errors: string[] };

export function validateDietPlanJson(raw: unknown): DietPlanValidationResult {
  const errors: string[] = [];

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errors: ['Diet plan JSON must be a JSON object.'] };
  }

  const obj = raw as Record<string, unknown>;

  if (obj['schemaVersion'] !== 1) {
    errors.push('Unsupported or missing "schemaVersion" (expected 1).');
  }

  const name = typeof obj['name'] === 'string' ? obj['name'].trim() : '';
  if (!name) {
    errors.push('Diet plan "name" is required and must be a non-empty string.');
  }

  const description =
    obj['description'] === undefined || obj['description'] === null
      ? null
      : typeof obj['description'] === 'string'
        ? obj['description'].trim() || null
        : (errors.push('"description" must be a string or null.'), null);

  const templateKey =
    obj['templateKey'] === undefined || obj['templateKey'] === null
      ? null
      : typeof obj['templateKey'] === 'string'
        ? normalizeFoodTypeKey(obj['templateKey']) || null
        : (errors.push('"templateKey" must be a string or null.'), null);

  const sourceUrl =
    obj['sourceUrl'] === undefined || obj['sourceUrl'] === null
      ? null
      : typeof obj['sourceUrl'] === 'string'
        ? obj['sourceUrl'].trim() || null
        : (errors.push('"sourceUrl" must be a string or null.'), null);

  const rawFoodTypes = obj['foodTypes'];
  const foodTypes: DietPlanJsonFoodTypeV1[] = [];
  const seenKeys = new Set<string>();

  if (!Array.isArray(rawFoodTypes) || rawFoodTypes.length === 0) {
    errors.push('"foodTypes" must be a non-empty array.');
  } else {
    rawFoodTypes.forEach((ftItem, idx) => {
      if (!ftItem || typeof ftItem !== 'object' || Array.isArray(ftItem)) {
        errors.push(`foodTypes[${idx}] must be an object.`);
        return;
      }
      const ft = ftItem as Record<string, unknown>;
      const ftName = typeof ft['name'] === 'string' ? ft['name'].trim() : '';
      const rawKey = typeof ft['key'] === 'string' ? ft['key'] : ftName;
      const key = normalizeFoodTypeKey(rawKey);
      const color = typeof ft['color'] === 'string' && HEX_COLOR_REGEX.test(ft['color'].trim()) ? ft['color'].trim() : '#22c55e';

      if (!key) {
        errors.push(`foodTypes[${idx}] is missing a valid "key".`);
        return;
      }
      if (!ftName) {
        errors.push(`foodTypes[${idx}] ("${key}") is missing a non-empty "name".`);
        return;
      }
      if (seenKeys.has(key)) {
        errors.push(`Duplicate foodType key "${key}" at foodTypes[${idx}].`);
        return;
      }
      seenKeys.add(key);
      foodTypes.push({ key, name: ftName, color });
    });
  }

  const rawRules = obj['rules'];
  const rules: DietPlanJsonRuleV1[] = [];

  if (!Array.isArray(rawRules) || rawRules.length === 0) {
    errors.push('"rules" must be a non-empty array.');
  } else {
    rawRules.forEach((rItem, idx) => {
      if (!rItem || typeof rItem !== 'object' || Array.isArray(rItem)) {
        errors.push(`rules[${idx}] must be an object.`);
        return;
      }
      const r = rItem as Record<string, unknown>;
      const foodTypeKey = typeof r['foodTypeKey'] === 'string' ? normalizeFoodTypeKey(r['foodTypeKey']) : '';
      if (!foodTypeKey) {
        errors.push(`rules[${idx}] is missing "foodTypeKey".`);
      } else if (seenKeys.size > 0 && !seenKeys.has(foodTypeKey)) {
        errors.push(`rules[${idx}] references unknown foodTypeKey "${foodTypeKey}".`);
      }

      const period = r['period'] as DietRulePeriod;
      if (!VALID_PERIODS.has(period)) {
        errors.push(`rules[${idx}] has invalid "period" (expected "day", "week", or "month").`);
      }

      const minVal = r['minCount'];
      const maxVal = r['maxCount'];
      const minCount =
        minVal === undefined || minVal === null
          ? null
          : typeof minVal === 'number' && Number.isInteger(minVal) && minVal >= 0
            ? minVal
            : (errors.push(`rules[${idx}] "minCount" must be a non-negative integer or null.`), null);
      const maxCount =
        maxVal === undefined || maxVal === null
          ? null
          : typeof maxVal === 'number' && Number.isInteger(maxVal) && maxVal >= 0
            ? maxVal
            : (errors.push(`rules[${idx}] "maxCount" must be a non-negative integer or null.`), null);

      if (minCount === null && maxCount === null) {
        errors.push(`rules[${idx}] must specify at least one of "minCount" or "maxCount".`);
      } else if (minCount !== null && maxCount !== null && minCount > maxCount) {
        errors.push(`rules[${idx}] has "minCount" (${minCount}) greater than "maxCount" (${maxCount}).`);
      }

      const notes =
        r['notes'] === undefined || r['notes'] === null
          ? null
          : typeof r['notes'] === 'string'
            ? r['notes'].trim() || null
            : (errors.push(`rules[${idx}] "notes" must be a string or null.`), null);

      rules.push({
        foodTypeKey,
        period,
        minCount,
        maxCount,
        notes,
      });
    });
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    data: {
      $schema: DIET_PLAN_SCHEMA_URI,
      schemaVersion: DIET_PLAN_SCHEMA_VERSION,
      name,
      description,
      templateKey,
      sourceUrl,
      foodTypes,
      rules,
    },
  };
}

export function serializeDietPlanToJson(
  plan: Pick<DietPlan, 'name' | 'description' | 'templateKey' | 'sourceUrl'>,
  rules: DietPlanRule[],
  foodTypes: FoodType[],
): DietPlanJsonV1 {
  const ftById = new Map(foodTypes.map((ft) => [ft.id, ft]));
  const sortedRules = [...rules].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

  const referencedTypes = new Map<string, DietPlanJsonFoodTypeV1>();
  const exportedRules: DietPlanJsonRuleV1[] = [];

  for (const rule of sortedRules) {
    const ft = ftById.get(rule.foodTypeId);
    if (!ft) continue;
    if (!referencedTypes.has(ft.key)) {
      referencedTypes.set(ft.key, {
        key: ft.key,
        name: ft.name,
        color: ft.color || '#22c55e',
      });
    }
    exportedRules.push({
      foodTypeKey: ft.key,
      period: rule.period,
      minCount: rule.minCount,
      maxCount: rule.maxCount,
      ...(rule.notes ? { notes: rule.notes } : {}),
    });
  }

  return {
    $schema: DIET_PLAN_SCHEMA_URI,
    schemaVersion: DIET_PLAN_SCHEMA_VERSION,
    name: plan.name,
    description: plan.description ?? null,
    ...(plan.templateKey ? { templateKey: plan.templateKey } : {}),
    ...(plan.sourceUrl ? { sourceUrl: plan.sourceUrl } : {}),
    foodTypes: Array.from(referencedTypes.values()),
    rules: exportedRules,
  };
}
