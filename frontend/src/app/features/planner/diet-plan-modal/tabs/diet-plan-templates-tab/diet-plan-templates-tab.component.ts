import { CommonModule } from '@angular/common';
import { Component, computed, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LucideCheck, LucideDownload, LucideExternalLink, LucideUpload } from '@lucide/angular';
import { formatRuleTargetLabel } from '../../../../../core/diet-plan-evaluator.js';
import { serializeDietPlanToJson, validateDietPlanJson } from '../../../../../core/diet-plan-schema.js';
import { BUILT_IN_DIET_PLAN_TEMPLATES } from '../../../../../core/diet-plan-templates.js';
import { DietPlan, DietPlanJsonRuleV1, DietPlanJsonV1, DietPlanRule, FoodType } from '../../../../../core/models.js';

@Component({
  selector: 'app-diet-plan-templates-tab',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideCheck, LucideDownload, LucideExternalLink, LucideUpload],
  templateUrl: './diet-plan-templates-tab.component.html',
  styleUrl: './diet-plan-templates-tab.component.scss',
})
export class DietPlanTemplatesTabComponent {
  readonly plans = input<DietPlan[]>([]);
  readonly rules = input<DietPlanRule[]>([]);
  readonly foodTypes = input<FoodType[]>([]);

  readonly templateImported = output<DietPlanJsonV1>();

  readonly builtInTemplates = BUILT_IN_DIET_PLAN_TEMPLATES;
  readonly rawJsonText = signal<string>('');
  readonly validationErrors = signal<string[]>([]);
  readonly importSuccessMessage = signal<string | null>(null);
  exportPlanId = '';

  readonly selectedExportPlan = computed<DietPlan | null>(() => {
    const list = this.plans();
    if (list.length === 0) return null;
    if (this.exportPlanId) {
      const found = list.find((p) => p.id === this.exportPlanId);
      if (found) return found;
    }
    return list.find((p) => p.isActive) ?? list[0];
  });

  importBuiltIn(template: DietPlanJsonV1): void {
    this.validationErrors.set([]);
    this.templateImported.emit(template);
    this.importSuccessMessage.set(`Imported and activated "${template.name}".`);
  }

  onJsonFileSelected(event: Event): void {
    const inputEl = event.target as HTMLInputElement | null;
    const file = inputEl?.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      this.rawJsonText.set(content);
      this.validationErrors.set([]);
      this.importSuccessMessage.set(null);
      if (inputEl) inputEl.value = '';
    };
    reader.readAsText(file);
  }

  validateAndImportCustomJson(): void {
    this.importSuccessMessage.set(null);
    const text = this.rawJsonText().trim();
    if (!text) {
      this.validationErrors.set(['Paste a Diet Plan JSON payload or select a .json file first.']);
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (err: any) {
      this.validationErrors.set([`Invalid JSON syntax: ${err?.message || 'Unable to parse JSON'}`]);
      return;
    }

    const validated = validateDietPlanJson(parsed);
    if (!validated.ok) {
      this.validationErrors.set(validated.errors);
      return;
    }

    this.validationErrors.set([]);
    this.templateImported.emit(validated.data);
    this.rawJsonText.set('');
    this.importSuccessMessage.set(`Imported and activated "${validated.data.name}".`);
  }

  downloadPlanJson(): void {
    const plan = this.selectedExportPlan();
    if (!plan) return;
    const planRules = this.rules().filter((r) => r.dietPlanId === plan.id);
    const exported = serializeDietPlanToJson(plan, planRules, this.foodTypes());
    const jsonString = JSON.stringify(exported, null, 2);
    const slug =
      plan.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'diet-plan';

    if (typeof document !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
      const blob = new Blob([jsonString], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${slug}.cambusa-diet-v1.json`;
      anchor.click();
      URL.revokeObjectURL(url);
    }
  }

  formatTemplateRule(template: DietPlanJsonV1, rule: DietPlanJsonRuleV1): string {
    const ft = template.foodTypes.find((f) => f.key === rule.foodTypeKey);
    const name = ft?.name || rule.foodTypeKey;
    return `${name}: ${formatRuleTargetLabel(rule.minCount, rule.maxCount, rule.period)}`;
  }
}
