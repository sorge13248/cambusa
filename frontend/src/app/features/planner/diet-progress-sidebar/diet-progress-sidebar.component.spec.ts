import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { DietProgressSidebarComponent } from './diet-progress-sidebar.component.js';

describe('DietProgressSidebarComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DietProgressSidebarComponent],
    }).compileComponents();
  });

  it('computes daily and weekly progress and unmapped planned product count', () => {
    const fixture = TestBed.createComponent(DietProgressSidebarComponent);
    fixture.componentRef.setInput('activePlan', {
      id: 'p1',
      householdId: 'h1',
      userId: 'u1',
      name: 'Mediterranean Diet',
      description: null,
      templateKey: 'mediterranean',
      sourceUrl: null,
      isActive: true,
    });
    fixture.componentRef.setInput('foodTypes', [
      { id: 'ft1', householdId: 'h1', key: 'vegetables', name: 'Vegetables', color: '#22c55e', sortOrder: 1 },
    ]);
    fixture.componentRef.setInput('rules', [
      {
        id: 'r1',
        householdId: 'h1',
        userId: 'u1',
        dietPlanId: 'p1',
        foodTypeId: 'ft1',
        period: 'day',
        minCount: 3,
        maxCount: null,
        notes: null,
        sortOrder: 1,
      },
    ]);
    fixture.componentRef.setInput('products', [
      { id: 'prod1', name: 'Broccoli', foodTypeId: 'ft1', parentProductId: null, active: true },
      { id: 'prod2', name: 'Mystery Snack', foodTypeId: null, parentProductId: null, active: true },
    ]);
    fixture.componentRef.setInput('weekDays', [
      { date: '2026-12-09', dayName: 'Wed', dateShort: 'Dec 9', dateLabel: 'Wednesday, Dec 9', isToday: true },
    ]);
    fixture.componentRef.setInput('entries', [
      { id: 'e1', householdId: 'h1', date: '2026-12-09', mealSlot: 'lunch', productId: 'prod1', userId: 'u1', sortOrder: 0 },
      { id: 'e2', householdId: 'h1', date: '2026-12-09', mealSlot: 'dinner', productId: 'prod2', userId: 'u1', sortOrder: 0 },
    ]);
    fixture.componentRef.setInput('currentUserId', 'u1');
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    expect(comp.dailyProgress()).toHaveLength(1);
    expect(comp.dailyProgress()[0].currentCount).toBe(1);
    expect(comp.dailyProgress()[0].deficit).toBe(2);
    expect(comp.unmappedPlannedCount()).toBe(1);
  });
});
