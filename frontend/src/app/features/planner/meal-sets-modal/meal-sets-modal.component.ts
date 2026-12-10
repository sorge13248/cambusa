import { CommonModule } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LucideCheck, LucideLayers, LucidePencil, LucidePlus, LucideTrash2, LucideX } from '@lucide/angular';
import {
  FoodType,
  Location,
  MealSet,
  Product,
  ProductGroup,
  QuantityUnit,
  SavedFilter,
  StockItem,
} from '../../../core/models.js';
import { ApiService } from '../../../core/api.service.js';
import { compareByName } from '../../../core/sorting.utils.js';
import {
  PantryCardItem,
  PantryInventoryGridComponent,
} from '../../../shared/components/pantry-inventory-grid/pantry-inventory-grid.component.js';

export interface MealSetsModalData {
  mealSets: MealSet[];
  products: Product[];
  stock: StockItem[];
  locations: Location[];
  productGroups: ProductGroup[];
  units: QuantityUnit[];
  savedFilters: SavedFilter[];
  expiringSoonDays: number;
  foodTypes?: FoodType[];
  initialCreateMode?: boolean;
  initialName?: string;
  initialProductIds?: string[];
}

export interface MealSetViewModel {
  mealSet: MealSet;
  productNames: string[];
  missingCount: number;
}

@Component({
  selector: 'app-meal-sets-modal',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    PantryInventoryGridComponent,
    LucideCheck,
    LucideLayers,
    LucidePencil,
    LucidePlus,
    LucideTrash2,
    LucideX,
  ],
  templateUrl: './meal-sets-modal.component.html',
  styleUrl: './meal-sets-modal.component.scss',
})
export class MealSetsModalComponent {
  readonly data = inject<MealSetsModalData>(DIALOG_DATA);
  private readonly dialogRef = inject(DialogRef);
  private readonly api = inject(ApiService);

  readonly mealSets = signal<MealSet[]>([...this.data.mealSets].sort(compareByName));
  readonly isEditing = signal<boolean>(Boolean(this.data.initialCreateMode));
  readonly editingSetId = signal<string | null>(null);
  readonly draftName = signal<string>(this.data.initialName ?? '');
  readonly draftProductIds = signal<string[]>(
    this.data.initialProductIds ? Array.from(new Set(this.data.initialProductIds)) : [],
  );
  readonly isSaving = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  private modified = false;

  readonly productMap = computed(() => new Map(this.data.products.map((p) => [p.id, p])));

  readonly setViewModels = computed<MealSetViewModel[]>(() => {
    const pMap = this.productMap();
    return this.mealSets().map((mealSet) => {
      const productNames: string[] = [];
      let missingCount = 0;
      for (const pid of mealSet.productIds) {
        const prod = pMap.get(pid);
        if (prod) {
          productNames.push(prod.name);
        } else {
          missingCount += 1;
        }
      }
      return { mealSet, productNames, missingCount };
    });
  });

  readonly selectedDraftProducts = computed<Product[]>(() => {
    const pMap = this.productMap();
    return this.draftProductIds()
      .map((id) => pMap.get(id))
      .filter((p): p is Product => Boolean(p));
  });

  startCreate(): void {
    this.editingSetId.set(null);
    this.draftName.set('');
    this.draftProductIds.set([]);
    this.errorMessage.set(null);
    this.isEditing.set(true);
  }

  startEdit(mealSet: MealSet): void {
    const pMap = this.productMap();
    this.editingSetId.set(mealSet.id);
    this.draftName.set(mealSet.name);
    this.draftProductIds.set(mealSet.productIds.filter((id) => pMap.has(id)));
    this.errorMessage.set(null);
    this.isEditing.set(true);
  }

  cancelEdit(): void {
    if (this.data.initialCreateMode && this.mealSets().length === 0 && !this.modified) {
      this.close();
      return;
    }
    this.isEditing.set(false);
    this.editingSetId.set(null);
    this.errorMessage.set(null);
  }

  onProductToggled(card: PantryCardItem): void {
    const current = this.draftProductIds();
    if (current.includes(card.productId)) {
      this.draftProductIds.set(current.filter((id) => id !== card.productId));
    } else {
      this.draftProductIds.set([...current, card.productId]);
    }
    this.errorMessage.set(null);
  }

  removeDraftProduct(productId: string): void {
    this.draftProductIds.set(this.draftProductIds().filter((id) => id !== productId));
  }

  async saveDraft(): Promise<void> {
    const name = this.draftName().trim();
    const productIds = this.draftProductIds();

    if (!name) {
      this.errorMessage.set('Please enter a name for the meal set.');
      return;
    }
    if (productIds.length === 0) {
      this.errorMessage.set('Please select at least one product.');
      return;
    }

    this.isSaving.set(true);
    this.errorMessage.set(null);
    try {
      const editId = this.editingSetId();
      if (editId) {
        const updated = await this.api.updateMealSet(editId, { name, productIds });
        if (updated) {
          this.mealSets.update((list) =>
            list.map((s) => (s.id === editId ? updated : s)).sort(compareByName),
          );
        }
      } else {
        const created = await this.api.createMealSet({ name, productIds });
        this.mealSets.update((list) => [...list, created].sort(compareByName));
      }
      this.modified = true;
      this.isEditing.set(false);
      this.editingSetId.set(null);
    } finally {
      this.isSaving.set(false);
    }
  }

  async deleteSet(mealSet: MealSet): Promise<void> {
    await this.api.deleteMealSet(mealSet.id);
    this.mealSets.update((list) => list.filter((s) => s.id !== mealSet.id));
    this.modified = true;
  }

  close(): void {
    this.dialogRef.close({
      modified: this.modified,
      mealSets: this.mealSets(),
    });
  }
}
