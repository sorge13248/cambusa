import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MEDITERRANEAN_DIET_TEMPLATE } from '../../../../../core/diet-plan-templates.js';
import { DietPlanTemplatesTabComponent } from './diet-plan-templates-tab.component.js';

describe('DietPlanTemplatesTabComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DietPlanTemplatesTabComponent],
    }).compileComponents();
  });

  it('emits templateImported for built-in templates and validates custom JSON', () => {
    const fixture = TestBed.createComponent(DietPlanTemplatesTabComponent);
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    const importSpy = vi.fn();
    comp.templateImported.subscribe(importSpy);

    comp.importBuiltIn(MEDITERRANEAN_DIET_TEMPLATE);
    expect(importSpy).toHaveBeenCalledWith(MEDITERRANEAN_DIET_TEMPLATE);

    comp.rawJsonText.set('{ invalid json');
    comp.validateAndImportCustomJson();
    expect(comp.validationErrors()[0]).toContain('Invalid JSON syntax');

    comp.rawJsonText.set(JSON.stringify(MEDITERRANEAN_DIET_TEMPLATE));
    comp.validateAndImportCustomJson();
    expect(comp.validationErrors()).toHaveLength(0);
    expect(importSpy).toHaveBeenCalledTimes(2);
  });
});
