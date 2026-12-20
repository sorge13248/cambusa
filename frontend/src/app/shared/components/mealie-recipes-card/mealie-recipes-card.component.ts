import { CommonModule } from '@angular/common';
import { Component, input, output } from '@angular/core';
import {
  LucideAlertCircle,
  LucideClock,
  LucideRotateCw,
  LucideUtensils,
} from '@lucide/angular';
import { MealieLinkedFood, MealieRecipeSummary } from '../../../core/models.js';

@Component({
  selector: 'app-mealie-recipes-card',
  standalone: true,
  imports: [
    CommonModule,
    LucideAlertCircle,
    LucideClock,
    LucideRotateCw,
    LucideUtensils,
  ],
  templateUrl: './mealie-recipes-card.component.html',
  styleUrl: './mealie-recipes-card.component.scss',
})
export class MealieRecipesCardComponent {
  readonly recipes = input<MealieRecipeSummary[]>([]);
  readonly foods = input<MealieLinkedFood[]>([]);
  readonly mealieUrl = input<string>('');
  readonly isLoading = input<boolean>(false);
  readonly isRefreshing = input<boolean>(false);
  readonly error = input<string | null>(null);
  readonly showHeader = input<boolean>(true);
  readonly embedded = input<boolean>(false);

  readonly refreshRequested = output<void>();

  getMealieFoodUrl(foodId: string): string {
    const base = this.mealieUrl().replace(/\/$/, '');
    return `${base}/g/home?foods=${encodeURIComponent(foodId)}`;
  }

  getMealieRecipeUrl(slug: string): string {
    const base = this.mealieUrl().replace(/\/$/, '');
    return `${base}/g/home/r/${encodeURIComponent(slug)}`;
  }

  openRecipe(slug: string): void {
    if (!slug) return;
    window.open(this.getMealieRecipeUrl(slug), '_blank', 'noopener,noreferrer');
  }

  onRefresh(): void {
    this.refreshRequested.emit();
  }
}
