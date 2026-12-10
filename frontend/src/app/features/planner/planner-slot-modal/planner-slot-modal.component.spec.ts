import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DIALOG_DATA, Dialog, DialogRef } from '@angular/cdk/dialog';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { of } from 'rxjs';
import { PlannerSlotModalComponent } from './planner-slot-modal.component.js';
import { PantryActionModalComponent } from '../../pantry/pantry-action-modal/pantry-action-modal.component.js';
import { ApiService } from '../../../core/api.service.js';
import { UndoService } from '../../../core/undo.service.js';

describe('PlannerSlotModalComponent', () => {
  let component: PlannerSlotModalComponent;
  let fixture: ComponentFixture<PlannerSlotModalComponent>;

  const mockDialogRef = { close: vi.fn() };
  const mockDialog = { open: vi.fn().mockReturnValue({ closed: { subscribe: vi.fn(), pipe: vi.fn() } }) };
  const mockUndo = { register: vi.fn() };
  const mockApi = {
    getStock: vi.fn().mockResolvedValue([
      { id: 's1', productId: 'p1', productName: 'Pasta', amount: 2, bestBeforeDate: '2026-12-01', isOpen: false },
    ]),
    openStock: vi.fn().mockResolvedValue({
      openedStockItem: { id: 's1-open', isOpen: true },
      originalStockItem: { id: 's1', amount: 1 },
      split: true,
      originalDate: '2026-12-01',
      originalLocationId: null,
    }),
    consumeStock: vi.fn().mockResolvedValue({ consumed: true, remaining: 1 }),
    deleteMealPlanEntry: vi.fn().mockResolvedValue(undefined),
    addMealSetToSlot: vi.fn().mockResolvedValue([
      { id: 'mp-set-1', householdId: 'h1', date: '2026-11-25', mealSlot: 'lunch', productId: 'p2', userId: 'u1', sortOrder: 1 },
      { id: 'mp-set-2', householdId: 'h1', date: '2026-11-25', mealSlot: 'lunch', productId: 'p3', userId: 'u1', sortOrder: 2 },
    ]),
    getStores: vi.fn().mockResolvedValue([]),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    await TestBed.configureTestingModule({
      imports: [PlannerSlotModalComponent],
      providers: [
        { provide: DialogRef, useValue: mockDialogRef },
        { provide: Dialog, useValue: mockDialog },
        { provide: ApiService, useValue: mockApi },
        { provide: UndoService, useValue: mockUndo },
        {
          provide: DIALOG_DATA,
          useValue: {
            date: '2026-11-25',
            dateLabel: 'Wednesday, Nov 25',
            mealSlot: 'lunch',
            mealSlotLabel: 'Lunch',
            entries: [
              { id: 'mp1', householdId: 'h1', date: '2026-11-25', mealSlot: 'lunch', productId: 'p1', userId: 'u1', sortOrder: 0 },
            ],
            stock: [
              { id: 's1', productId: 'p1', productName: 'Pasta', amount: 3, bestBeforeDate: '2026-11-28', isOpen: false },
            ],
            products: [{ id: 'p1', name: 'Pasta', quStockId: 'qu1' }],
            locations: [],
            productGroups: [],
            units: [{ id: 'qu1', name: 'packs' }],
            savedFilters: [],
            members: [{ id: 'm1', userId: 'u1', displayName: 'Federico', pictureUrl: 'https://example.com/a.jpg', role: 'owner' }],
            expiringSoonDays: 5,
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PlannerSlotModalComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should display food with total stock, earliest expiry, user avatar, and action buttons', () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(el.textContent).toContain('Pasta');
    expect(el.textContent).toContain('3 packs');
    expect(el.querySelector('.planner-user-avatar img')?.getAttribute('src')).toBe('https://example.com/a.jpg');
    expect(el.querySelectorAll('.btn-header-add').length).toBe(1);
    expect(el.textContent).toContain('Open 1');
    expect(el.textContent).toContain('Consume 1');
  });

  it('should call openStock and register undo on Open 1 click', async () => {
    await component.openOne(component.foodItems()[0]);
    expect(mockApi.openStock).toHaveBeenCalledWith('s1', 1);
    expect(mockUndo.register).toHaveBeenCalledTimes(1);
  });

  it('should call consumeStock and register undo on Consume 1 click', async () => {
    await component.consumeOne(component.foodItems()[0]);
    expect(mockApi.consumeStock).toHaveBeenCalledWith('s1', 1);
    expect(mockUndo.register).toHaveBeenCalledTimes(1);
  });

  it('should open PantryActionModalComponent when clicking info button', async () => {
    mockDialog.open.mockReturnValue({ closed: of({ refreshed: true }) });
    const infoBtn = fixture.nativeElement.querySelector('button[aria-label="Open Pantry actions"]') as HTMLButtonElement;
    expect(infoBtn).toBeTruthy();

    await component.openPantryInfoModal(component.foodItems()[0]);

    expect(mockDialog.open).toHaveBeenCalledWith(
      PantryActionModalComponent,
      expect.objectContaining({
        data: expect.objectContaining({
          product: expect.objectContaining({ id: 'p1' }),
        }),
      }),
    );
    expect(mockApi.getStock).toHaveBeenCalled();
  });

  it('should pass initialEntries and update entries on add/remove from product picker', () => {
    mockDialog.open.mockReturnValue({ closed: of(undefined) });
    component.openProductPicker();

    const openCall = mockDialog.open.mock.calls.at(-1);
    const config = openCall?.[1] as {
      data: {
        initialEntries: Array<{ id: string }>;
        onEntryAdded: (entry: { id: string; householdId: string; date: string; mealSlot: string; productId: string; userId: string | null; sortOrder: number }) => void;
        onEntryRemoved: (entryId: string) => void;
      };
    };

    expect(config.data.initialEntries.map((e) => e.id)).toEqual(['mp1']);

    config.data.onEntryAdded({
      id: 'mp2',
      householdId: 'h1',
      date: '2026-11-25',
      mealSlot: 'lunch',
      productId: 'p2',
      userId: 'u1',
      sortOrder: 1,
    });
    expect(component.entries().map((e) => e.id)).toEqual(['mp1', 'mp2']);

    config.data.onEntryRemoved('mp1');
    expect(component.entries().map((e) => e.id)).toEqual(['mp2']);
  });

  it('should apply a meal set to the slot and register undo', async () => {
    const mealSet = {
      id: 'set-1',
      householdId: 'h1',
      name: 'Standard Lunch',
      productIds: ['p2', 'p3'],
    };

    await component.applyMealSet(mealSet);

    expect(mockApi.addMealSetToSlot).toHaveBeenCalledWith(mealSet, '2026-11-25', 'lunch');
    expect(component.entries().map((e) => e.id)).toEqual(['mp1', 'mp-set-1', 'mp-set-2']);
    expect(mockUndo.register).toHaveBeenCalledTimes(1);

    const undoArg = mockUndo.register.mock.calls[0][0] as { onUndo: () => Promise<void> };
    await undoArg.onUndo();
    expect(mockApi.deleteMealPlanEntry).toHaveBeenCalledWith('mp-set-1');
    expect(mockApi.deleteMealPlanEntry).toHaveBeenCalledWith('mp-set-2');
    expect(component.entries().map((e) => e.id)).toEqual(['mp1']);
  });
});
