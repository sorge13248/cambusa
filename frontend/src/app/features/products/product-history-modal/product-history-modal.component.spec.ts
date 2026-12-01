import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { signal } from '@angular/core';
import { vi } from 'vitest';
import { ProductHistoryModalComponent } from './product-history-modal.component.js';
import { ApiService } from '../../../core/api.service.js';
import { SyncService } from '../../../core/sync.service.js';
import { StockHistory } from '../../../core/models.js';

describe('ProductHistoryModalComponent', () => {
  let component: ProductHistoryModalComponent;
  let fixture: ComponentFixture<ProductHistoryModalComponent>;
  let mockApiService: any;
  let mockDialogRef: any;

  const mockEntries: StockHistory[] = [
    {
      id: 'h-1',
      householdId: 'hh-1',
      productId: 'p-1',
      stockItemId: 's-1',
      userId: 'u-1',
      action: 'purchase',
      details: { amount: 2, unitName: 'Bottles', toLocationName: 'Pantry' },
      occurredAt: '2026-12-01T10:00:00.000Z',
    },
    {
      id: 'h-2',
      householdId: 'hh-1',
      productId: 'p-1',
      stockItemId: 's-1',
      userId: 'u-1',
      action: 'move',
      details: { amount: 1, unitName: 'Bottles', fromLocationName: 'Pantry', toLocationName: 'Fridge' },
      occurredAt: '2026-12-01T12:00:00.000Z',
    },
  ];

  beforeEach(async () => {
    mockApiService = {
      getProductHistory: vi.fn().mockResolvedValue(mockEntries),
    };
    mockDialogRef = { close: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [ProductHistoryModalComponent],
      providers: [
        {
          provide: DIALOG_DATA,
          useValue: {
            product: { id: 'p-1', householdId: 'hh-1', name: 'Olive Oil', pictureFileNames: [] },
          },
        },
        { provide: DialogRef, useValue: mockDialogRef },
        { provide: ApiService, useValue: mockApiService },
        { provide: SyncService, useValue: { onSyncCompleted: signal(0) } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ProductHistoryModalComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('should load and sort history newest-first', () => {
    expect(mockApiService.getProductHistory).toHaveBeenCalledWith('p-1');
    const items = component.filteredEntries();
    expect(items.length).toBe(2);
    expect(items[0].id).toBe('h-2');
    expect(items[1].id).toBe('h-1');
  });

  it('should filter entries by action', () => {
    component.setFilter('purchase');
    expect(component.filteredEntries().length).toBe(1);
    expect(component.filteredEntries()[0].action).toBe('purchase');
  });

  it('should format timestamp using browser locale Date', () => {
    const formatted = component.formatTimestamp('2026-12-01T12:00:00.000Z');
    expect(formatted.length).toBeGreaterThan(0);
    expect(formatted).not.toBe('2026-12-01T12:00:00.000Z');
  });
});
