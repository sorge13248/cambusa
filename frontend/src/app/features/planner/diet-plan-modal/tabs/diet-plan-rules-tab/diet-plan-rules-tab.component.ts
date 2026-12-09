import { CommonModule } from '@angular/common';
import { Component, computed, effect, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LucideCheck, LucideExternalLink, LucidePencil, LucidePlus, LucideTrash2 } from '@lucide/angular';
import { formatRuleTargetLabel } from '../../../../../core/diet-plan-evaluator.js';
import { DietPlan, DietPlanRule, DietRulePeriod, FoodType } from '../../../../../core/models.js';

export interface SaveRuleEvent {
  id?: string;
  dietPlanId: string;
  foodTypeId: string;
  period: DietRulePeriod;
  minCount: number | null;
  maxCount: number | null;
  notes: string | null;
}

@Component({
  selector: 'app-diet-plan-rules-tab',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    LucideCheck,
    LucideExternalLink,
    LucidePencil,
    LucidePlus,
    LucideTrash2,
  ],
  templateUrl: './diet-plan-rules-tab.component.html',
  styleUrl: './diet-plan-rules-tab.component.scss',
})
export class DietPlanRulesTabComponent {
  readonly plans = input<DietPlan[]>([]);
  readonly rules = input<DietPlanRule[]>([]);
  readonly foodTypes = input<FoodType[]>([]);

  readonly planActivated = output<string | null>();
  readonly planCreated = output<{ name: string; description: string | null; activate: boolean }>();
  readonly planUpdated = output<{ id: string; name: string; description: string | null }>();
  readonly planDeleted = output<string>();
  readonly ruleSaved = output<SaveRuleEvent>();
  readonly ruleDeleted = output<string>();

  readonly selectedPlanId = signal<string | null>(null);
  readonly isCreatingPlan = signal<boolean>(false);
  newPlanName = '';
  newPlanDescription = '';

  readonly editingPlanMeta = signal<boolean>(false);
  editPlanName = '';
  editPlanDescription = '';

  readonly editingRuleId = signal<string | null>(null);
  ruleFoodTypeId = '';
  rulePeriod: DietRulePeriod = 'week';
  ruleMinCount: number | null = 2;
  ruleMaxCount: number | null = null;
  ruleNotes = '';
  readonly ruleError = signal<string | null>(null);

  readonly activePlanId = computed<string | null>(() => {
    const active = this.plans().find((p) => p.isActive);
    return active?.id ?? null;
  });

  readonly selectedPlan = computed<DietPlan | null>(() => {
    const list = this.plans();
    if (list.length === 0) return null;
    const selId = this.selectedPlanId();
    if (selId) {
      const found = list.find((p) => p.id === selId);
      if (found) return found;
    }
    return list.find((p) => p.isActive) ?? list[0];
  });

  readonly selectedPlanRules = computed<DietPlanRule[]>(() => {
    const plan = this.selectedPlan();
    if (!plan) return [];
    return this.rules()
      .filter((r) => r.dietPlanId === plan.id)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  });

  readonly foodTypeMap = computed<Map<string, FoodType>>(
    () => new Map(this.foodTypes().map((ft) => [ft.id, ft])),
  );

  constructor() {
    effect(() => {
      const fts = this.foodTypes();
      if (!this.ruleFoodTypeId && fts.length > 0) {
        this.ruleFoodTypeId = fts[0].id;
      }
    });
  }

  onActivePlanSelect(planId: string | null): void {
    this.planActivated.emit(planId || null);
    if (planId) {
      this.selectedPlanId.set(planId);
    }
  }

  selectPlanForEditing(planId: string): void {
    this.selectedPlanId.set(planId);
    this.editingPlanMeta.set(false);
    this.cancelRuleEdit();
  }

  submitCreatePlan(): void {
    const trimmed = this.newPlanName.trim();
    if (!trimmed) return;
    this.planCreated.emit({
      name: trimmed,
      description: this.newPlanDescription.trim() || null,
      activate: true,
    });
    this.newPlanName = '';
    this.newPlanDescription = '';
    this.isCreatingPlan.set(false);
  }

  startEditPlanMeta(): void {
    const plan = this.selectedPlan();
    if (!plan) return;
    this.editPlanName = plan.name;
    this.editPlanDescription = plan.description || '';
    this.editingPlanMeta.set(true);
  }

  savePlanMeta(): void {
    const plan = this.selectedPlan();
    const trimmed = this.editPlanName.trim();
    if (!plan || !trimmed) return;
    this.planUpdated.emit({
      id: plan.id,
      name: trimmed,
      description: this.editPlanDescription.trim() || null,
    });
    this.editingPlanMeta.set(false);
  }

  deleteCurrentPlan(): void {
    const plan = this.selectedPlan();
    if (!plan) return;
    this.planDeleted.emit(plan.id);
  }

  startEditRule(rule: DietPlanRule): void {
    this.editingRuleId.set(rule.id);
    this.ruleFoodTypeId = rule.foodTypeId;
    this.rulePeriod = rule.period;
    this.ruleMinCount = rule.minCount;
    this.ruleMaxCount = rule.maxCount;
    this.ruleNotes = rule.notes || '';
    this.ruleError.set(null);
  }

  cancelRuleEdit(): void {
    this.editingRuleId.set(null);
    this.ruleMinCount = 2;
    this.ruleMaxCount = null;
    this.ruleNotes = '';
    this.ruleError.set(null);
  }

  submitRule(): void {
    const plan = this.selectedPlan();
    if (!plan) return;
    if (!this.ruleFoodTypeId) {
      this.ruleError.set('Please select a food type first.');
      return;
    }
    const min =
      this.ruleMinCount !== null && this.ruleMinCount !== undefined && String(this.ruleMinCount) !== ''
        ? Math.max(0, Math.floor(Number(this.ruleMinCount)))
        : null;
    const max =
      this.ruleMaxCount !== null && this.ruleMaxCount !== undefined && String(this.ruleMaxCount) !== ''
        ? Math.max(0, Math.floor(Number(this.ruleMaxCount)))
        : null;

    if (min === null && max === null) {
      this.ruleError.set('Specify at least a minimum or a maximum frequency.');
      return;
    }
    if (min !== null && max !== null && min > max) {
      this.ruleError.set('Minimum count cannot exceed maximum count.');
      return;
    }

    this.ruleError.set(null);
    this.ruleSaved.emit({
      id: this.editingRuleId() || undefined,
      dietPlanId: plan.id,
      foodTypeId: this.ruleFoodTypeId,
      period: this.rulePeriod,
      minCount: min,
      maxCount: max,
      notes: this.ruleNotes.trim() || null,
    });
    this.cancelRuleEdit();
  }

  formatTarget(rule: DietPlanRule): string {
    return formatRuleTargetLabel(rule.minCount, rule.maxCount, rule.period);
  }
}
