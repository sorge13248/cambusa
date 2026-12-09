import { CommonModule } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LucideApple, LucideX } from '@lucide/angular';
import { ApiService } from '../../../core/api.service.js';
import { DietPlan, DietPlanJsonV1, DietPlanRule, FoodType, Product } from '../../../core/models.js';
import { TabItem, TabViewComponent } from '../../../shared/components/tab-view/tab-view.component.js';
import { DietPlanFoodTypesTabComponent } from './tabs/diet-plan-food-types-tab/diet-plan-food-types-tab.component.js';
import { DietPlanRulesTabComponent, SaveRuleEvent } from './tabs/diet-plan-rules-tab/diet-plan-rules-tab.component.js';
import { DietPlanTemplatesTabComponent } from './tabs/diet-plan-templates-tab/diet-plan-templates-tab.component.js';

export type DietPlanModalTab = 'rules' | 'templates' | 'food-types';

export interface DietPlanModalData {
  initialTab?: DietPlanModalTab;
}

@Component({
  selector: 'app-diet-plan-modal',
  standalone: true,
  imports: [
    CommonModule,
    TabViewComponent,
    DietPlanRulesTabComponent,
    DietPlanTemplatesTabComponent,
    DietPlanFoodTypesTabComponent,
    LucideApple,
    LucideX,
  ],
  templateUrl: './diet-plan-modal.component.html',
  styleUrl: './diet-plan-modal.component.scss',
})
export class DietPlanModalComponent implements OnInit {
  private readonly rawData = inject<DietPlanModalData | null>(DIALOG_DATA, { optional: true });
  private readonly dialogRef = inject(DialogRef);
  private readonly api = inject(ApiService);

  readonly activeTab = signal<DietPlanModalTab>(this.rawData?.initialTab ?? 'rules');
  readonly isLoading = signal<boolean>(true);
  readonly plans = signal<DietPlan[]>([]);
  readonly rules = signal<DietPlanRule[]>([]);
  readonly foodTypes = signal<FoodType[]>([]);
  readonly products = signal<Product[]>([]);
  private modified = false;

  readonly tabs = computed<TabItem<DietPlanModalTab>[]>(() => [
    {
      id: 'rules',
      label: 'My Plans & Rules',
      lucideIcon: 'apple',
      badge: this.plans().length > 0 ? this.plans().length : null,
    },
    { id: 'templates', label: 'Templates & JSON', lucideIcon: 'book-open' },
    {
      id: 'food-types',
      label: 'Food Types',
      lucideIcon: 'tag',
      badge: this.foodTypes().length > 0 ? this.foodTypes().length : null,
    },
  ]);

  ngOnInit(): void {
    void this.loadAll();
  }

  async loadAll(): Promise<void> {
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

      if (plans.length === 0 && !this.rawData?.initialTab) {
        this.activeTab.set('templates');
      }
    } finally {
      this.isLoading.set(false);
    }
  }

  async onPlanActivated(planId: string | null): Promise<void> {
    const updated = await this.api.setActiveDietPlan(planId);
    this.plans.set(updated);
    this.modified = true;
  }

  async onPlanCreated(event: { name: string; description: string | null; activate: boolean }): Promise<void> {
    await this.api.saveDietPlan({
      name: event.name,
      description: event.description,
      isActive: event.activate,
    });
    this.plans.set(await this.api.getDietPlans());
    this.modified = true;
  }

  async onPlanUpdated(event: { id: string; name: string; description: string | null }): Promise<void> {
    await this.api.saveDietPlan({
      id: event.id,
      name: event.name,
      description: event.description,
    });
    this.plans.set(await this.api.getDietPlans());
    this.modified = true;
  }

  async onPlanDeleted(planId: string): Promise<void> {
    await this.api.deleteDietPlan(planId);
    this.plans.set(await this.api.getDietPlans());
    this.rules.set(await this.api.getDietPlanRules());
    this.modified = true;
  }

  async onRuleSaved(event: SaveRuleEvent): Promise<void> {
    await this.api.saveDietPlanRule(event);
    this.rules.set(await this.api.getDietPlanRules());
    this.modified = true;
  }

  async onRuleDeleted(ruleId: string): Promise<void> {
    await this.api.deleteDietPlanRule(ruleId);
    this.rules.set(await this.api.getDietPlanRules());
    this.modified = true;
  }

  async onTemplateImported(template: DietPlanJsonV1): Promise<void> {
    await this.api.importDietPlanJson(template, true);
    const [plans, rules, foodTypes] = await Promise.all([
      this.api.getDietPlans(),
      this.api.getDietPlanRules(),
      this.api.getFoodTypes(),
    ]);
    this.plans.set(plans);
    this.rules.set(rules);
    this.foodTypes.set(foodTypes);
    this.modified = true;
    this.activeTab.set('rules');
  }

  async onFoodTypeCreated(event: { name: string; color: string }): Promise<void> {
    await this.api.createFoodType(event);
    this.foodTypes.set(await this.api.getFoodTypes());
    this.modified = true;
  }

  async onFoodTypeUpdated(event: { id: string; name: string; color: string }): Promise<void> {
    await this.api.updateFoodType(event.id, { name: event.name, color: event.color });
    this.foodTypes.set(await this.api.getFoodTypes());
    this.modified = true;
  }

  async onFoodTypeDeleted(id: string): Promise<void> {
    await this.api.deleteFoodType(id);
    const [foodTypes, rules, products] = await Promise.all([
      this.api.getFoodTypes(),
      this.api.getDietPlanRules(),
      this.api.getProducts(true),
    ]);
    this.foodTypes.set(foodTypes);
    this.rules.set(rules);
    this.products.set(products);
    this.modified = true;
  }

  async onLoadStandardPresets(): Promise<void> {
    const foodTypes = await this.api.ensureStandardFoodTypes();
    this.foodTypes.set(foodTypes);
    this.modified = true;
  }

  async onProductFoodTypeChanged(event: { productId: string; foodTypeId: string | null }): Promise<void> {
    await this.api.updateProduct(event.productId, { foodTypeId: event.foodTypeId });
    this.products.update((list) =>
      list.map((p) => (p.id === event.productId ? { ...p, foodTypeId: event.foodTypeId } : p)),
    );
    this.modified = true;
  }

  close(): void {
    this.dialogRef.close({ refreshed: this.modified });
  }
}
