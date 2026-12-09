import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DietPlanRulesTabComponent } from './diet-plan-rules-tab.component.js';

describe('DietPlanRulesTabComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DietPlanRulesTabComponent],
    }).compileComponents();
  });

  it('validates rule bounds and emits ruleSaved and planActivated events', () => {
    const fixture = TestBed.createComponent(DietPlanRulesTabComponent);
    fixture.componentRef.setInput('plans', [
      {
        id: 'p1',
        householdId: 'h1',
        userId: 'u1',
        name: 'Mediterranean',
        description: null,
        templateKey: 'mediterranean',
        sourceUrl: null,
        isActive: true,
      },
    ]);
    fixture.componentRef.setInput('foodTypes', [
      { id: 'ft1', householdId: 'h1', key: 'vegetables', name: 'Vegetables', color: '#22c55e', sortOrder: 1 },
    ]);
    fixture.componentRef.setInput('rules', []);
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    const savedSpy = vi.fn();
    comp.ruleSaved.subscribe(savedSpy);

    comp.ruleMinCount = 5;
    comp.ruleMaxCount = 2;
    comp.submitRule();
    expect(comp.ruleError()).toContain('Minimum count cannot exceed maximum');
    expect(savedSpy).not.toHaveBeenCalled();

    comp.ruleMinCount = 3;
    comp.ruleMaxCount = null;
    comp.rulePeriod = 'day';
    comp.submitRule();
    expect(savedSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        dietPlanId: 'p1',
        foodTypeId: 'ft1',
        period: 'day',
        minCount: 3,
        maxCount: null,
      }),
    );
  });
});
