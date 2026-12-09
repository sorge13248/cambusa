import { CommonModule } from '@angular/common';
import { Component, computed, effect, inject, OnInit, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Dialog } from '@angular/cdk/dialog';
import { firstValueFrom } from 'rxjs';
import { LucideBookOpen, LucideSlidersHorizontal, LucideTag } from '@lucide/angular';
import { ApiService } from '../../../../core/api.service.js';
import { AuthService } from '../../../../core/auth.service.js';
import { resolveEffectiveProductFoodTypeMap } from '../../../../core/diet-plan-evaluator.js';
import { DietPlan, DietPlanRule, FoodType, Product } from '../../../../core/models.js';
import { SyncService } from '../../../../core/sync.service.js';
import {
  DietPlanModalComponent,
  DietPlanModalTab,
} from '../../../planner/diet-plan-modal/diet-plan-modal.component.js';

@Component({
  selector: 'app-profile-diet-plan',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    LucideBookOpen,
    LucideSlidersHorizontal,
    LucideTag,
  ],
  templateUrl: './profile-diet-plan.component.html',
  styleUrl: './profile-diet-plan.component.scss',
})
export class ProfileDietPlanComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService, { optional: true });
  private readonly sync = inject(SyncService, { optional: true });
  private readonly dialog = inject(Dialog);

  readonly toast = output<{ type: 'success' | 'error'; message: string }>();

  readonly plans = signal<DietPlan[]>([]);
  readonly rules = signal<DietPlanRule[]>([]);
  readonly foodTypes = signal<FoodType[]>([]);
  readonly products = signal<Product[]>([]);
  readonly isLoading = signal<boolean>(true);

  private lastHouseholdId: string | null = null;
  private lastSyncCount = 0;

  readonly activePlan = computed<DietPlan | null>(
    () => this.plans().find((p) => p.isActive) ?? null,
  );

  readonly activePlanRuleCount = computed<number>(() => {
    const plan = this.activePlan();
    if (!plan) return 0;
    return this.rules().filter((r) => r.dietPlanId === plan.id).length;
  });

  readonly classifiedProductsCount = computed<number>(() => {
    const activeProds = this.products().filter((p) => p.active !== false);
    const map = resolveEffectiveProductFoodTypeMap(this.products(), this.foodTypes());
    return activeProds.filter((p) => map.has(p.id)).length;
  });

  readonly totalActiveProductsCount = computed<number>(
    () => this.products().filter((p) => p.active !== false).length,
  );

  constructor() {
    this.lastSyncCount = this.sync?.onSyncCompleted() ?? 0;
    effect(() => {
      const hhId = this.auth?.activeHouseholdId() ?? null;
      if (hhId && hhId !== this.lastHouseholdId) {
        this.lastHouseholdId = hhId;
        untracked(() => void this.loadData());
      }
    });
    effect(() => {
      const syncCounter = this.sync?.onSyncCompleted() ?? 0;
      if (syncCounter > this.lastSyncCount) {
        this.lastSyncCount = syncCounter;
        untracked(() => void this.loadData());
      }
    });
  }

  ngOnInit(): void {
    void this.loadData();
  }

  async loadData(): Promise<void> {
    this.isLoading.set(true);
    try {
      const [plans, rules, foodTypes, products] = await Promise.all([
        this.api.getDietPlans(),
        this.api.getDietPlanRules(),
        this.api.getFoodTypes(),
        this.api.getProducts(true),
      ]);
      this.plans.set(plans);
      this.rules.set(rules);
      this.foodTypes.set(foodTypes);
      this.products.set(products);
    } finally {
      this.isLoading.set(false);
    }
  }

  async onActivePlanChanged(planId: string | null): Promise<void> {
    const updated = await this.api.setActiveDietPlan(planId || null);
    this.plans.set(updated);
    this.toast.emit({
      type: 'success',
      message: planId ? 'Personal diet plan activated' : 'Diet plan guidance disabled',
    });
  }

  async openManager(initialTab: DietPlanModalTab): Promise<void> {
    const ref = this.dialog.open(DietPlanModalComponent, {
      data: { initialTab },
    });
    await firstValueFrom(ref.closed).catch(() => null);
    await this.loadData();
  }
}
