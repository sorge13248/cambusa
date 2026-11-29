import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideRouter } from '@angular/router';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PlannerProductPickerModalComponent } from './planner-product-picker-modal.component.js';
import { ApiService } from '../../../core/api.service.js';

describe('PlannerProductPickerModalComponent', () => {
  let component: PlannerProductPickerModalComponent;
  let fixture: ComponentFixture<PlannerProductPickerModalComponent>;

  const mockDialogRef = { close: vi.fn() };
  const onEntryAdded = vi.fn();
  const onEntryRemoved = vi.fn();
  const mockApi = {
    addMealPlanEntry: vi.fn().mockImplementation(async (payload: { date: string; mealSlot: string; productId: string }) => ({
      id: `mp-${payload.productId}`,
      householdId: 'h1',
      date: payload.date,
      mealSlot: payload.mealSlot,
      productId: payload.productId,
      userId: 'u1',
      sortOrder: 0,
    })),
    deleteMealPlanEntry: vi.fn().mockResolvedValue(undefined),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    await TestBed.configureTestingModule({
      imports: [PlannerProductPickerModalComponent],
      providers: [
        provideRouter([]),
        { provide: DialogRef, useValue: mockDialogRef },
        { provide: ApiService, useValue: mockApi },
        {
          provide: DIALOG_DATA,
          useValue: {
            date: '2026-11-25',
            mealSlot: 'lunch',
            mealSlotLabel: 'Lunch',
            dateLabel: 'Wednesday, Nov 25',
            stock: [{ id: 's1', productId: 'p1', productName: 'Pasta', amount: 2, bestBeforeDate: '2027-01-01' }],
            products: [
              { id: 'p1', name: 'Pasta', active: true },
              { id: 'p2', name: 'Olive Oil', active: true },
            ],
            locations: [],
            productGroups: [],
            units: [],
            savedFilters: [],
            expiringSoonDays: 5,
            initialEntries: [],
            onEntryAdded,
            onEntryRemoved,
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PlannerProductPickerModalComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should add product on card click and stay open with Added feedback', async () => {
    const card = fixture.nativeElement.querySelector('.stock-card') as HTMLElement;
    expect(card).toBeTruthy();
    card.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(mockApi.addMealPlanEntry).toHaveBeenCalledWith({
      date: '2026-11-25',
      mealSlot: 'lunch',
      productId: 'p1',
    });
    expect(component.addedCount()).toBe(1);
    expect(component.selectedProductIds()).toContain('p1');
    expect(mockDialogRef.close).not.toHaveBeenCalled();
  });

  it('should display out-of-stock products with pantry out-of-stock styling and allow adding them', async () => {
    const outOfStockCard = fixture.nativeElement.querySelector('.stock-card.is-out-of-stock') as HTMLElement;
    expect(outOfStockCard).toBeTruthy();
    expect(outOfStockCard.textContent).toContain('Olive Oil');
    expect(outOfStockCard.querySelector('.badge-out-of-stock')?.textContent?.trim()).toBe('Out of stock');

    outOfStockCard.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(mockApi.addMealPlanEntry).toHaveBeenCalledWith({
      date: '2026-11-25',
      mealSlot: 'lunch',
      productId: 'p2',
    });
    expect(component.selectedProductIds()).toContain('p2');
  });

  it('should toggle off (remove) a product when clicked a second time instead of adding duplicates', async () => {
    const card = fixture.nativeElement.querySelector('.stock-card') as HTMLElement;
    expect(card).toBeTruthy();

    card.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(mockApi.addMealPlanEntry).toHaveBeenCalledTimes(1);
    expect(onEntryAdded).toHaveBeenCalledTimes(1);
    expect(component.selectedProductIds()).toContain('p1');
    expect(component.addedCount()).toBe(1);

    card.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(mockApi.deleteMealPlanEntry).toHaveBeenCalledWith('mp-p1');
    expect(onEntryRemoved).toHaveBeenCalledWith('mp-p1');
    expect(mockApi.addMealPlanEntry).toHaveBeenCalledTimes(1);
    expect(component.selectedProductIds()).not.toContain('p1');
    expect(component.addedCount()).toBe(0);
  });

  it('should remove an initially present entry when clicked', async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [PlannerProductPickerModalComponent],
      providers: [
        provideRouter([]),
        { provide: DialogRef, useValue: mockDialogRef },
        { provide: ApiService, useValue: mockApi },
        {
          provide: DIALOG_DATA,
          useValue: {
            date: '2026-11-25',
            mealSlot: 'lunch',
            mealSlotLabel: 'Lunch',
            dateLabel: 'Wednesday, Nov 25',
            stock: [{ id: 's1', productId: 'p1', productName: 'Pasta', amount: 2, bestBeforeDate: '2027-01-01' }],
            products: [{ id: 'p1', name: 'Pasta', active: true }],
            locations: [],
            productGroups: [],
            units: [],
            savedFilters: [],
            expiringSoonDays: 5,
            initialEntries: [
              { id: 'mp-existing', householdId: 'h1', date: '2026-11-25', mealSlot: 'lunch', productId: 'p1', userId: 'u1', sortOrder: 0 },
            ],
            onEntryAdded,
            onEntryRemoved,
          },
        },
      ],
    }).compileComponents();

    const localFixture = TestBed.createComponent(PlannerProductPickerModalComponent);
    const localComponent = localFixture.componentInstance;
    localFixture.detectChanges();

    expect(localComponent.selectedProductIds()).toContain('p1');

    const card = localFixture.nativeElement.querySelector('.stock-card') as HTMLElement;
    card.click();
    await localFixture.whenStable();
    localFixture.detectChanges();

    expect(mockApi.deleteMealPlanEntry).toHaveBeenCalledWith('mp-existing');
    expect(onEntryRemoved).toHaveBeenCalledWith('mp-existing');
    expect(localComponent.selectedProductIds()).not.toContain('p1');
    expect(localComponent.addedCount()).toBe(0);
  });
});
