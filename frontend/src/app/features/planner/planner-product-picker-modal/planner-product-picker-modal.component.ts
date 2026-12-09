import { CommonModule } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LucideX } from '@lucide/angular';
import {
  FoodType,
  HouseholdMemberDto,
  Location,
  MealPlanEntry,
  MealSlot,
  Product,
  ProductGroup,
  QuantityUnit,
  SavedFilter,
  StockItem,
} from '../../../core/models.js';
import { ApiService } from '../../../core/api.service.js';
import {
  PantryCardItem,
  PantryInventoryGridComponent,
} from '../../../shared/components/pantry-inventory-grid/pantry-inventory-grid.component.js';

export interface PlannerProductPickerModalData {
  date: string;
  mealSlot: MealSlot;
  mealSlotLabel: string;
  dateLabel: string;
  stock: StockItem[];
  products: Product[];
  locations: Location[];
  productGroups: ProductGroup[];
  units: QuantityUnit[];
  savedFilters: SavedFilter[];
  expiringSoonDays: number;
  foodTypes?: FoodType[];
  recommendedFoodTypeIds?: string[];
  exceededFoodTypeIds?: string[];
  initialFoodTypeId?: string;
  members?: HouseholdMemberDto[];
  initialProductIds?: string[];
  initialEntries?: MealPlanEntry[];
  onEntryAdded?: (entry: MealPlanEntry) => void;
  onEntryRemoved?: (entryId: string) => void;
}

@Component({
  selector: 'app-planner-product-picker-modal',
  standalone: true,
  imports: [CommonModule, PantryInventoryGridComponent, LucideX],
  templateUrl: './planner-product-picker-modal.component.html',
  styleUrl: './planner-product-picker-modal.component.scss',
})
export class PlannerProductPickerModalComponent {
  readonly data = inject<PlannerProductPickerModalData>(DIALOG_DATA);
  private readonly dialogRef = inject(DialogRef);
  private readonly api = inject(ApiService);

  private readonly entries = signal<MealPlanEntry[]>(this.data.initialEntries ? [...this.data.initialEntries] : []);
  private readonly fallbackSelectedIds = signal<string[]>(
    this.data.initialEntries
      ? []
      : this.data.initialProductIds
        ? [...this.data.initialProductIds]
        : [],
  );
  private readonly sessionAddedEntryIds = new Set<string>();
  private readonly pendingProductIds = new Set<string>();

  readonly selectedProductIds = computed<string[]>(() => {
    const ids = new Set<string>(this.fallbackSelectedIds());
    for (const entry of this.entries()) {
      ids.add(entry.productId);
    }
    return Array.from(ids);
  });
  readonly addedCount = signal<number>(0);
  readonly selectedConsumerIds = signal<string[] | null>(null);

  selectEveryone(): void {
    this.selectedConsumerIds.set(null);
  }

  toggleConsumerMember(userId: string): void {
    const cur = this.selectedConsumerIds();
    if (!cur || cur.length === 0) {
      this.selectedConsumerIds.set([userId]);
      return;
    }
    if (cur.includes(userId)) {
      const next = cur.filter((id) => id !== userId);
      this.selectedConsumerIds.set(next.length > 0 ? next : null);
    } else {
      this.selectedConsumerIds.set([...cur, userId]);
    }
  }

  isMemberSelected(userId: string): boolean {
    const cur = this.selectedConsumerIds();
    return Boolean(cur && cur.includes(userId));
  }

  async onProductPicked(card: PantryCardItem): Promise<void> {
    if (this.pendingProductIds.has(card.productId)) {
      return;
    }

    this.pendingProductIds.add(card.productId);
    try {
      const existingEntries = this.entries().filter((e) => e.productId === card.productId);
      if (existingEntries.length > 0) {
        let removedSessionEntries = 0;
        for (const entry of existingEntries) {
          await this.api.deleteMealPlanEntry(entry.id);
          if (this.sessionAddedEntryIds.delete(entry.id)) {
            removedSessionEntries += 1;
          }
          this.data.onEntryRemoved?.(entry.id);
        }

        const removedIds = new Set(existingEntries.map((e) => e.id));
        this.entries.update((list) => list.filter((e) => !removedIds.has(e.id)));
        this.fallbackSelectedIds.update((ids) => ids.filter((id) => id !== card.productId));
        if (removedSessionEntries > 0) {
          this.addedCount.update((c) => Math.max(0, c - removedSessionEntries));
        }
        return;
      }

      if (this.fallbackSelectedIds().includes(card.productId)) {
        this.fallbackSelectedIds.update((ids) => ids.filter((id) => id !== card.productId));
        return;
      }

      const consumers = this.selectedConsumerIds();
      const entry = await this.api.addMealPlanEntry({
        date: this.data.date,
        mealSlot: this.data.mealSlot,
        productId: card.productId,
        ...(consumers && consumers.length > 0 ? { consumerUserIds: consumers } : {}),
      });

      this.entries.update((list) => [...list, entry]);
      this.sessionAddedEntryIds.add(entry.id);
      this.addedCount.update((c) => c + 1);
      this.data.onEntryAdded?.(entry);
    } finally {
      this.pendingProductIds.delete(card.productId);
    }
  }

  close(): void {
    this.dialogRef.close({ addedCount: this.addedCount() });
  }
}
