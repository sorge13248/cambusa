import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DietPlanFoodTypesTabComponent } from './diet-plan-food-types-tab.component.js';

describe('DietPlanFoodTypesTabComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DietPlanFoodTypesTabComponent],
    }).compileComponents();
  });

  it('emits foodTypeCreated and counts mapped products', () => {
    const fixture = TestBed.createComponent(DietPlanFoodTypesTabComponent);
    fixture.componentRef.setInput('foodTypes', [
      { id: 'ft1', householdId: 'h1', key: 'vegetables', name: 'Vegetables', color: '#22c55e', sortOrder: 1 },
    ]);
    fixture.componentRef.setInput('products', [
      { id: 'p1', name: 'Spinach', foodTypeId: 'ft1' },
      { id: 'p2', name: 'Kale', foodTypeId: 'ft1' },
    ]);
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    expect(comp.productCountByFoodType().get('ft1')).toBe(2);

    const createSpy = vi.fn();
    comp.foodTypeCreated.subscribe(createSpy);
    comp.newName = 'Fermented Foods';
    comp.newColor = '#10b981';
    comp.submitNewFoodType();
    expect(createSpy).toHaveBeenCalledWith({ name: 'Fermented Foods', color: '#10b981' });
  });
});
