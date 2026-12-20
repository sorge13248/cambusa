import { ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { MealieRecipesCardComponent } from './mealie-recipes-card.component.js';

describe('MealieRecipesCardComponent', () => {
  let component: MealieRecipesCardComponent;
  let fixture: ComponentFixture<MealieRecipesCardComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MealieRecipesCardComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(MealieRecipesCardComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('mealieUrl', 'https://mealie.local/');
    fixture.componentRef.setInput('recipes', [
      { id: 'rec-1', slug: 'pasta-carbonara', name: 'Pasta Carbonara', totalTime: '25 min', imageUrl: null },
    ]);
    fixture.componentRef.setInput('foods', [{ id: 'f-1', name: 'Pasta' }]);
    fixture.detectChanges();
  });

  it('should render recipes and foods and build Mealie URLs properly', () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.recipe-title')?.textContent).toContain('Pasta Carbonara');
    expect(el.querySelector('.food-link-pill')?.getAttribute('href')).toBe(
      'https://mealie.local/g/home?foods=f-1',
    );
    expect(component.getMealieRecipeUrl('pasta-carbonara')).toBe(
      'https://mealie.local/g/home/r/pasta-carbonara',
    );
  });

  it('should emit refreshRequested when refresh button is clicked', () => {
    const spy = vi.fn();
    component.refreshRequested.subscribe(spy);
    const btn: HTMLButtonElement | null = fixture.nativeElement.querySelector('.btn-refresh-mealie');
    btn?.click();
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
