import { CommonModule } from '@angular/common';
import { Component, computed, effect, input, output, signal } from '@angular/core';
import {
  LucideAlertTriangle,
  LucideCheck,
  LucideExternalLink,
  LucideLayers,
  LucideSlidersHorizontal,
} from '@lucide/angular';
import {
  DietRuleProgress,
  evaluateDietPlanProgress,
  resolveEffectiveProductFoodTypeMap,
} from '../../../core/diet-plan-evaluator.js';
import { DietPlan, DietPlanRule, FoodType, MealPlanEntry, Product } from '../../../core/models.js';
import { WeekDayColumn } from '../planner.component.js';

@Component({
  selector: 'app-diet-progress-sidebar',
  standalone: true,
  imports: [
    CommonModule,
    LucideAlertTriangle,
    LucideCheck,
    LucideExternalLink,
    LucideLayers,
    LucideSlidersHorizontal,
  ],
  templateUrl: './diet-progress-sidebar.component.html',
  styleUrl: './diet-progress-sidebar.component.scss',
})
export class DietProgressSidebarComponent {
  readonly activePlan = input<DietPlan | null>(null);
  readonly rules = input<DietPlanRule[]>([]);
  readonly foodTypes = input<FoodType[]>([]);
  readonly products = input<Product[]>([]);
  readonly entries = input<MealPlanEntry[]>([]);
  readonly weekDays = input<WeekDayColumn[]>([]);
  readonly currentUserId = input<string | null>(null);

  readonly configurePlanClicked = output<void>();
  readonly openMappingClicked = output<void>();

  readonly selectedDate = signal<string>('');

  constructor() {
    effect(() => {
      const days = this.weekDays();
      if (days.length === 0) return;
      const cur = this.selectedDate();
      if (!cur || !days.some((d) => d.date === cur)) {
        const todayCol = days.find((d) => d.isToday);
        this.selectedDate.set(todayCol ? todayCol.date : days[0].date);
      }
    });
  }

  readonly effectiveReferenceDate = computed<string>(() => {
    const sel = this.selectedDate();
    if (sel) return sel;
    const days = this.weekDays();
    return days.find((d) => d.isToday)?.date || days[0]?.date || new Date().toISOString().slice(0, 10);
  });

  readonly activePlanRules = computed<DietPlanRule[]>(() => {
    const plan = this.activePlan();
    if (!plan) return [];
    return this.rules().filter((r) => r.dietPlanId === plan.id);
  });

  readonly allProgress = computed<DietRuleProgress[]>(() =>
    evaluateDietPlanProgress({
      entries: this.entries(),
      products: this.products(),
      foodTypes: this.foodTypes(),
      rules: this.activePlanRules(),
      referenceDate: this.effectiveReferenceDate(),
      userId: this.currentUserId(),
    }),
  );

  readonly dailyProgress = computed<DietRuleProgress[]>(() =>
    this.allProgress().filter((p) => p.period === 'day'),
  );

  readonly weeklyProgress = computed<DietRuleProgress[]>(() =>
    this.allProgress().filter((p) => p.period === 'week'),
  );

  readonly monthlyProgress = computed<DietRuleProgress[]>(() =>
    this.allProgress().filter((p) => p.period === 'month'),
  );

  readonly unmappedPlannedCount = computed<number>(() => {
    const days = this.weekDays();
    if (days.length === 0) return 0;
    const start = days[0].date;
    const end = days[days.length - 1].date;
    const effMap = resolveEffectiveProductFoodTypeMap(this.products(), this.foodTypes());
    const unmappedProductIds = new Set<string>();
    for (const e of this.entries()) {
      if (e.date >= start && e.date <= end && !effMap.has(e.productId)) {
        unmappedProductIds.add(e.productId);
      }
    }
    return unmappedProductIds.size;
  });

  selectDay(date: string): void {
    this.selectedDate.set(date);
  }
}
