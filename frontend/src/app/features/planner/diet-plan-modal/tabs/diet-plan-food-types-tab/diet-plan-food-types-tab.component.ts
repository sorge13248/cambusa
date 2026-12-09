import { CommonModule } from '@angular/common';
import { Component, computed, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LucideCheck, LucidePencil, LucidePlus, LucideSparkles, LucideTrash2 } from '@lucide/angular';
import { FoodType, Product } from '../../../../../core/models.js';

@Component({
  selector: 'app-diet-plan-food-types-tab',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideCheck, LucidePencil, LucidePlus, LucideSparkles, LucideTrash2],
  templateUrl: './diet-plan-food-types-tab.component.html',
  styleUrl: './diet-plan-food-types-tab.component.scss',
})
export class DietPlanFoodTypesTabComponent {
  readonly foodTypes = input<FoodType[]>([]);
  readonly products = input<Product[]>([]);

  readonly foodTypeCreated = output<{ name: string; color: string }>();
  readonly foodTypeUpdated = output<{ id: string; name: string; color: string }>();
  readonly foodTypeDeleted = output<string>();
  readonly loadStandardPresets = output<void>();

  newName = '';
  newColor = '#22c55e';

  readonly editingId = signal<string | null>(null);
  editName = '';
  editColor = '#22c55e';

  readonly productCountByFoodType = computed<Map<string, number>>(() => {
    const counts = new Map<string, number>();
    for (const p of this.products()) {
      if (p.foodTypeId) {
        counts.set(p.foodTypeId, (counts.get(p.foodTypeId) ?? 0) + 1);
      }
    }
    return counts;
  });

  submitNewFoodType(): void {
    const trimmed = this.newName.trim();
    if (!trimmed) return;
    this.foodTypeCreated.emit({
      name: trimmed,
      color: this.newColor || '#22c55e',
    });
    this.newName = '';
  }

  startEdit(ft: FoodType): void {
    this.editingId.set(ft.id);
    this.editName = ft.name;
    this.editColor = ft.color || '#22c55e';
  }

  saveEdit(id: string): void {
    const trimmed = this.editName.trim();
    if (!trimmed) return;
    this.foodTypeUpdated.emit({
      id,
      name: trimmed,
      color: this.editColor || '#22c55e',
    });
    this.editingId.set(null);
  }
}
