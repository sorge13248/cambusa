import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { vi } from 'vitest';
import { ApiService } from '../../../core/api.service.js';
import { MealSetsModalComponent, MealSetsModalData } from './meal-sets-modal.component.js';

describe('MealSetsModalComponent', () => {
  let fixture: ComponentFixture<MealSetsModalComponent>;
  let component: MealSetsModalComponent;
  let dialogRefSpy: { close: ReturnType<typeof vi.fn> };
  let apiSpy: {
    createMealSet: ReturnType<typeof vi.fn>;
    updateMealSet: ReturnType<typeof vi.fn>;
    deleteMealSet: ReturnType<typeof vi.fn>;
  };

  const mockData: MealSetsModalData = {
    mealSets: [
      {
        id: 'set-1',
        householdId: 'hh-1',
        name: 'Standard Breakfast',
        productIds: ['p-1', 'p-2'],
      },
    ],
    products: [
      { id: 'p-1', householdId: 'hh-1', name: 'Coffee' } as any,
      { id: 'p-2', householdId: 'hh-1', name: 'Oats' } as any,
      { id: 'p-3', householdId: 'hh-1', name: 'Milk' } as any,
    ],
    stock: [],
    locations: [],
    productGroups: [],
    units: [],
    savedFilters: [],
    expiringSoonDays: 5,
  };

  beforeEach(async () => {
    dialogRefSpy = { close: vi.fn() };
    apiSpy = {
      createMealSet: vi.fn().mockImplementation(async (data) => ({
        id: 'set-new',
        householdId: 'hh-1',
        name: data.name,
        productIds: data.productIds,
      })),
      updateMealSet: vi.fn().mockImplementation(async (id, data) => ({
        id,
        householdId: 'hh-1',
        name: data.name ?? 'Updated',
        productIds: data.productIds ?? [],
      })),
      deleteMealSet: vi.fn().mockResolvedValue(undefined),
    };

    await TestBed.configureTestingModule({
      imports: [MealSetsModalComponent],
      providers: [
        { provide: DIALOG_DATA, useValue: mockData },
        { provide: DialogRef, useValue: dialogRefSpy },
        { provide: ApiService, useValue: apiSpy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(MealSetsModalComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create and list existing meal sets', () => {
    expect(component).toBeTruthy();
    expect(component.setViewModels().length).toBe(1);
    expect(component.setViewModels()[0].productNames).toEqual(['Coffee', 'Oats']);
  });

  it('should create a new meal set with selected products', async () => {
    component.startCreate();
    component.draftName.set('Quick Snack');
    component.onProductToggled({ productId: 'p-3' } as any);

    await component.saveDraft();

    expect(apiSpy.createMealSet).toHaveBeenCalledWith({
      name: 'Quick Snack',
      productIds: ['p-3'],
    });
    expect(component.mealSets().some((s) => s.name === 'Quick Snack')).toBe(true);
    expect(component.isEditing()).toBe(false);
  });

  it('should delete a meal set', async () => {
    await component.deleteSet(mockData.mealSets[0]);
    expect(apiSpy.deleteMealSet).toHaveBeenCalledWith('set-1');
    expect(component.mealSets().length).toBe(0);
  });
});
