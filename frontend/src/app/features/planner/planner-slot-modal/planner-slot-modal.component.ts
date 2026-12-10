import { CommonModule } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { DIALOG_DATA, Dialog, DialogRef } from '@angular/cdk/dialog';
import { firstValueFrom } from 'rxjs';
import {
  LucideCalendar,
  LucideInfo,
  LucideLayers,
  LucidePackage,
  LucidePlus,
  LucideTrash2,
  LucideX,
} from '@lucide/angular';
import {
  FoodType,
  HouseholdMemberDto,
  Location,
  MealPlanEntry,
  MealSet,
  MealSlot,
  Product,
  ProductGroup,
  QuantityUnit,
  SavedFilter,
  StockItem,
  Store,
} from '../../../core/models.js';
import { resolveEffectiveProductFoodTypeMap } from '../../../core/diet-plan-evaluator.js';
import { ApiService } from '../../../core/api.service.js';
import { UndoService } from '../../../core/undo.service.js';
import { calculateAggregatedProductStock, calculateProductTotalStock } from '../../../core/stock-utils.js';
import { LocalDatePipe } from '../../../shared/pipes/local-date.pipe.js';
import { PlannerProductPickerModalComponent } from '../planner-product-picker-modal/planner-product-picker-modal.component.js';
import { MealSetsModalComponent } from '../meal-sets-modal/meal-sets-modal.component.js';
import { PantryActionModalComponent } from '../../pantry/pantry-action-modal/pantry-action-modal.component.js';

export interface PlannerSlotModalData {
  date: string;
  dateLabel: string;
  mealSlot: MealSlot;
  mealSlotLabel: string;
  entries: MealPlanEntry[];
  mealSets?: MealSet[];
  stock: StockItem[];
  products: Product[];
  locations: Location[];
  productGroups: ProductGroup[];
  units: QuantityUnit[];
  stores?: Store[];
  savedFilters: SavedFilter[];
  members: HouseholdMemberDto[];
  expiringSoonDays: number;
  foodTypes?: FoodType[];
  recommendedFoodTypeIds?: string[];
  exceededFoodTypeIds?: string[];
  recommendedFoodTypes?: FoodType[];
}

export interface SlotFoodViewModel {
  entry: MealPlanEntry;
  productName: string;
  productPictureFileName: string | null;
  totalAmount: number;
  aggregatedAmount: number;
  quName: string | null;
  earliestBestBeforeDate: string | null;
  urgency: 'expired' | 'due_soon' | 'ok' | 'none';
  urgencyLabel: string | null;
  hasUnopenedBatch: boolean;
  batches: StockItem[];
  addedByMember: HouseholdMemberDto | null;
  addedByInitials: string;
  foodType: FoodType | null;
  consumerLabel: string | null;
}

@Component({
  selector: 'app-planner-slot-modal',
  standalone: true,
  imports: [
    CommonModule,
    LocalDatePipe,
    LucideCalendar,
    LucideInfo,
    LucideLayers,
    LucidePackage,
    LucidePlus,
    LucideTrash2,
    LucideX,
  ],
  templateUrl: './planner-slot-modal.component.html',
  styleUrl: './planner-slot-modal.component.scss',
})
export class PlannerSlotModalComponent {
  readonly data = inject<PlannerSlotModalData>(DIALOG_DATA);
  private readonly dialogRef = inject(DialogRef);
  private readonly dialog = inject(Dialog);
  private readonly api = inject(ApiService);
  private readonly undoService = inject(UndoService);

  readonly entries = signal<MealPlanEntry[]>([...this.data.entries]);
  readonly mealSets = signal<MealSet[]>(this.data.mealSets ? [...this.data.mealSets] : []);
  readonly stock = signal<StockItem[]>([...this.data.stock]);
  readonly isApplyingSet = signal<boolean>(false);
  private modified = false;
  private mealSetsModified = false;

  readonly foodItems = computed<SlotFoodViewModel[]>(() => {
    const prodMap = new Map(this.data.products.map((p) => [p.id, p]));
    const unitMap = new Map(this.data.units.map((u) => [u.id, u]));
    const memberMap = new Map(this.data.members.map((m) => [m.userId, m]));
    const effFoodTypes = resolveEffectiveProductFoodTypeMap(this.data.products, this.data.foodTypes ?? []);
    const allStock = this.stock();
    const expDays = this.data.expiringSoonDays || 5;

    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const target = new Date(today.getFullYear(), today.getMonth(), today.getDate() + expDays);
    const targetStr = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`;

    return this.entries().map((entry) => {
      const prod = prodMap.get(entry.productId);
      const batches = allStock
        .filter((s) => s.productId === entry.productId)
        .sort((a, b) => {
          if (!a.bestBeforeDate) return 1;
          if (!b.bestBeforeDate) return -1;
          return a.bestBeforeDate.localeCompare(b.bestBeforeDate);
        });

      const totalAmount = calculateProductTotalStock(entry.productId, allStock);
      const aggregatedAmount = calculateAggregatedProductStock(entry.productId, this.data.products, allStock);
      const unit = prod?.quStockId ? unitMap.get(prod.quStockId) : undefined;
      const quName = batches[0]?.quName || unit?.name || null;

      const earliestBatch = batches.find((b) => b.bestBeforeDate && !b.bestBeforeDate.startsWith('2999')) || batches[0];
      const earliestBestBeforeDate =
        earliestBatch?.bestBeforeDate && !earliestBatch.bestBeforeDate.startsWith('2999')
          ? earliestBatch.bestBeforeDate
          : null;

      let urgency: 'expired' | 'due_soon' | 'ok' | 'none' = 'none';
      let urgencyLabel: string | null = null;
      if (earliestBestBeforeDate) {
        const bbd = earliestBestBeforeDate.slice(0, 10);
        if (bbd < todayStr) {
          urgency = 'expired';
        } else if (bbd <= targetStr) {
          urgency = 'due_soon';
        } else {
          urgency = 'ok';
        }

        const expParts = bbd.split('-');
        const expDate = new Date(Number(expParts[0]), Number(expParts[1]) - 1, Number(expParts[2]));
        const diffDays = Math.round((expDate.getTime() - today.getTime()) / (1000 * 3600 * 24));
        if (diffDays < 0) urgencyLabel = `${Math.abs(diffDays)}d overdue`;
        else if (diffDays === 0) urgencyLabel = 'Expires today';
        else urgencyLabel = `${diffDays}d left`;
      }

      const addedByMember = entry.userId ? memberMap.get(entry.userId) ?? null : null;
      const addedByInitials = this.computeInitials(addedByMember?.displayName);
      const foodType = effFoodTypes.get(entry.productId)?.foodType ?? null;
      let consumerLabel: string | null = null;
      if (this.data.members.length > 1) {
        if (!entry.consumerUserIds || entry.consumerUserIds.length === 0) {
          consumerLabel = 'Everyone';
        } else {
          consumerLabel = entry.consumerUserIds
            .map((uid) => memberMap.get(uid)?.displayName || 'Member')
            .join(', ');
        }
      }

      return {
        entry,
        productName: prod?.name || batches[0]?.productName || 'Unknown Product',
        productPictureFileName:
          (prod?.pictureFileNames && prod.pictureFileNames[0]) || batches[0]?.productPictureFileName || null,
        totalAmount,
        aggregatedAmount,
        quName,
        earliestBestBeforeDate,
        urgency,
        urgencyLabel,
        hasUnopenedBatch: batches.some((b) => !b.isOpen),
        batches,
        addedByMember,
        addedByInitials,
        foodType,
        consumerLabel,
      };
    });
  });

  private computeInitials(name?: string | null): string {
    if (!name) return '?';
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  }

  private async refreshStock(): Promise<void> {
    const items = await this.api.getStock(this.data.expiringSoonDays);
    this.stock.set(items);
    this.modified = true;
  }

  async openOne(item: SlotFoodViewModel): Promise<void> {
    const unopened = item.batches.filter((b) => !b.isOpen);
    const targetBatch = unopened[0];
    if (!targetBatch) return;

    const result = await this.api.openStock(targetBatch.id, 1);
    await this.refreshStock();

    this.undoService.register({
      description: `Opened 1 ${item.quName || 'unit'} of ${item.productName}`,
      onUndo: async () => {
        await this.api.revertOpen({
          openedStockItemId: result.openedStockItem.id,
          originalStockItemId: result.originalStockItem ? result.originalStockItem.id : targetBatch.id,
          split: result.split,
          amount: 1,
          originalDate: result.originalDate,
          originalLocationId: result.originalLocationId,
          historyId: result.historyId,
        });
        await this.refreshStock();
      },
    });
  }

  async consumeOne(item: SlotFoodViewModel): Promise<void> {
    const targetBatch = item.batches[0];
    if (!targetBatch || item.totalAmount <= 0) return;

    const consumeRes = await this.api.consumeStock(targetBatch.id, 1);
    await this.refreshStock();

    this.undoService.register({
      description: `Consumed 1 ${item.quName || 'unit'} of ${item.productName}`,
      onUndo: async () => {
        if (consumeRes?.historyId) {
          await this.api.deleteStockHistoryEntry(consumeRes.historyId);
        }
        await this.api.addStock(
          {
            productId: targetBatch.productId,
            amount: 1,
            locationId: targetBatch.locationId,
            bestBeforeDate: targetBatch.bestBeforeDate,
          },
          { skipHistory: true },
        );
        await this.refreshStock();
      },
    });
  }

  async removeEntry(item: SlotFoodViewModel): Promise<void> {
    const removed = item.entry;
    await this.api.deleteMealPlanEntry(removed.id);
    this.entries.update((list) => list.filter((e) => e.id !== removed.id));
    this.modified = true;

    this.undoService.register({
      description: `Removed ${item.productName} from ${this.data.mealSlotLabel}`,
      onUndo: async () => {
        const restored = await this.api.addMealPlanEntry({
          date: removed.date,
          mealSlot: removed.mealSlot,
          productId: removed.productId,
          sortOrder: removed.sortOrder,
        });
        this.entries.update((list) => [...list, restored]);
        this.modified = true;
      },
    });
  }

  openProductPicker(initialFoodTypeId?: string): void {
    const ref = this.dialog.open(PlannerProductPickerModalComponent, {
      disableClose: false,
      data: {
        date: this.data.date,
        dateLabel: this.data.dateLabel,
        mealSlot: this.data.mealSlot,
        mealSlotLabel: this.data.mealSlotLabel,
        stock: this.stock(),
        products: this.data.products,
        locations: this.data.locations,
        productGroups: this.data.productGroups,
        units: this.data.units,
        savedFilters: this.data.savedFilters,
        expiringSoonDays: this.data.expiringSoonDays,
        foodTypes: this.data.foodTypes,
        recommendedFoodTypeIds: this.data.recommendedFoodTypeIds,
        exceededFoodTypeIds: this.data.exceededFoodTypeIds,
        initialFoodTypeId,
        members: this.data.members,
        initialEntries: this.entries(),
        onEntryAdded: (entry: MealPlanEntry) => {
          this.entries.update((list) => [...list, entry]);
          this.modified = true;
        },
        onEntryRemoved: (entryId: string) => {
          this.entries.update((list) => list.filter((e) => e.id !== entryId));
          this.modified = true;
        },
      },
    });

    firstValueFrom(ref.closed).catch(() => {});
  }

  async openPantryInfoModal(item: SlotFoodViewModel): Promise<void> {
    const product = this.data.products.find((p) => p.id === item.entry.productId);
    if (!product) return;

    const stores =
      this.data.stores && this.data.stores.length > 0
        ? this.data.stores
        : typeof this.api.getStores === 'function'
          ? await this.api.getStores().catch(() => [])
          : [];

    const ref = this.dialog.open(PantryActionModalComponent, {
      data: {
        product,
        stockItems: this.stock(),
        locations: this.data.locations,
        stores,
        units: this.data.units,
        allProducts: this.data.products,
        productGroups: this.data.productGroups,
      },
    });

    const result = await firstValueFrom(ref.closed).catch(() => null);
    if (result && typeof result === 'object' && (result as { refreshed?: boolean }).refreshed) {
      await this.refreshStock();
    }
  }

  async applyMealSet(mealSet: MealSet): Promise<void> {
    if (this.isApplyingSet()) return;
    this.isApplyingSet.set(true);
    try {
      const created = await this.api.addMealSetToSlot(mealSet, this.data.date, this.data.mealSlot);
      if (created.length === 0) return;

      this.entries.update((list) => [...list, ...created]);
      this.modified = true;

      const createdIds = created.map((e) => e.id);
      this.undoService.register({
        description: `Added "${mealSet.name}" (${created.length} items) to ${this.data.mealSlotLabel}`,
        onUndo: async () => {
          await Promise.all(createdIds.map((id) => this.api.deleteMealPlanEntry(id)));
          const idSet = new Set(createdIds);
          this.entries.update((list) => list.filter((e) => !idSet.has(e.id)));
          this.modified = true;
        },
      });
    } finally {
      this.isApplyingSet.set(false);
    }
  }

  openMealSetsModal(saveCurrentAsSet = false): void {
    const initialProductIds = saveCurrentAsSet
      ? Array.from(new Set(this.entries().map((e) => e.productId)))
      : undefined;

    const ref = this.dialog.open(MealSetsModalComponent, {
      disableClose: false,
      data: {
        mealSets: this.mealSets(),
        products: this.data.products,
        stock: this.stock(),
        locations: this.data.locations,
        productGroups: this.data.productGroups,
        units: this.data.units,
        savedFilters: this.data.savedFilters,
        expiringSoonDays: this.data.expiringSoonDays,
        foodTypes: this.data.foodTypes,
        ...(saveCurrentAsSet ? { initialCreateMode: true, initialProductIds } : {}),
      },
    });

    firstValueFrom(ref.closed)
      .then((res: any) => {
        if (res?.mealSets) {
          this.mealSets.set(res.mealSets);
        }
        if (res?.modified) {
          this.mealSetsModified = true;
          this.modified = true;
        }
      })
      .catch(() => {});
  }

  close(): void {
    this.dialogRef.close({
      refreshed: this.modified,
      ...(this.mealSetsModified ? { mealSets: this.mealSets() } : {}),
    });
  }
}
