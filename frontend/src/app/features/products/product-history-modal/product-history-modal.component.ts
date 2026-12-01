import { CommonModule } from '@angular/common';
import { Component, computed, effect, inject, OnInit, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  LucideAlertTriangle,
  LucideArrowRight,
  LucideArrowRightLeft,
  LucideCalendar,
  LucideHistory,
  LucideMapPin,
  LucidePackage,
  LucidePackageOpen,
  LucideShoppingCart,
  LucideUtensils,
  LucideX,
} from '@lucide/angular';
import { ApiService } from '../../../core/api.service.js';
import { Product, StockHistory, StockHistoryAction } from '../../../core/models.js';
import { SyncService } from '../../../core/sync.service.js';
import { LocalDatePipe } from '../../../shared/pipes/local-date.pipe.js';

export interface ProductHistoryModalData {
  product: Product;
}

export type HistoryFilter = 'all' | StockHistoryAction;

@Component({
  selector: 'app-product-history-modal',
  standalone: true,
  imports: [
    CommonModule,
    LocalDatePipe,
    LucideAlertTriangle,
    LucideArrowRight,
    LucideArrowRightLeft,
    LucideCalendar,
    LucideHistory,
    LucideMapPin,
    LucidePackage,
    LucidePackageOpen,
    LucideShoppingCart,
    LucideUtensils,
    LucideX,
  ],
  templateUrl: './product-history-modal.component.html',
  styleUrl: './product-history-modal.component.scss',
})
export class ProductHistoryModalComponent implements OnInit {
  readonly data = inject<ProductHistoryModalData>(DIALOG_DATA);
  private readonly dialogRef = inject(DialogRef);
  private readonly api = inject(ApiService);
  private readonly syncService = inject(SyncService, { optional: true });

  readonly isLoading = signal<boolean>(true);
  readonly entries = signal<StockHistory[]>([]);
  readonly activeFilter = signal<HistoryFilter>('all');

  private lastSyncCounter = 0;

  readonly filteredEntries = computed<StockHistory[]>(() => {
    const filter = this.activeFilter();
    const list = this.entries();
    const filtered = filter === 'all' ? list : list.filter((e) => e.action === filter);
    return [...filtered].sort(
      (a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime(),
    );
  });

  readonly filterCounts = computed(() => {
    const list = this.entries();
    return {
      all: list.length,
      purchase: list.filter((e) => e.action === 'purchase').length,
      consume: list.filter((e) => e.action === 'consume').length,
      open: list.filter((e) => e.action === 'open').length,
      move: list.filter((e) => e.action === 'move').length,
    };
  });

  constructor() {
    this.lastSyncCounter = this.syncService?.onSyncCompleted() ?? 0;
    effect(() => {
      const syncCounter = this.syncService?.onSyncCompleted() ?? 0;
      if (syncCounter > this.lastSyncCounter) {
        this.lastSyncCounter = syncCounter;
        void this.loadHistory();
      }
    });
  }

  ngOnInit(): void {
    void this.loadHistory();
  }

  async loadHistory(): Promise<void> {
    try {
      const items = await this.api.getProductHistory(this.data.product.id);
      this.entries.set(items);
    } finally {
      this.isLoading.set(false);
    }
  }

  setFilter(filter: HistoryFilter): void {
    this.activeFilter.set(filter);
  }

  formatTimestamp(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  }

  formatFullTimestamp(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleString();
  }

  getActionLabel(entry: StockHistory): string {
    switch (entry.action) {
      case 'purchase':
        return 'Purchased';
      case 'consume':
        return entry.details?.isSpoiled ? 'Consumed (Spoiled)' : 'Consumed';
      case 'open':
        return 'Opened';
      case 'move':
        return 'Moved';
    }
  }

  formatAmount(entry: StockHistory): string {
    const amount = entry.details?.amount;
    if (amount === undefined || amount === null) return '';
    const unit = entry.details?.unitName ? ` ${entry.details.unitName}` : '';
    const prefix = entry.action === 'purchase' ? '+' : entry.action === 'consume' ? '-' : '';
    return `${prefix}${amount}${unit}`;
  }

  hasLocationTransferOnOpen(entry: StockHistory): boolean {
    if (entry.action !== 'open') return false;
    const fromId = entry.details?.fromLocationId ?? null;
    const toId = entry.details?.toLocationId ?? null;
    return Boolean(toId && fromId !== toId);
  }

  close(): void {
    this.dialogRef.close();
  }
}
