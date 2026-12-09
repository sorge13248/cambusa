import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiService } from '../../../core/api.service.js';
import { MEDITERRANEAN_DIET_TEMPLATE } from '../../../core/diet-plan-templates.js';
import { DietPlanModalComponent } from './diet-plan-modal.component.js';

describe('DietPlanModalComponent', () => {
  let mockApi: Record<string, ReturnType<typeof vi.fn>>;

  beforeEach(async () => {
    mockApi = {
      getDietPlans: vi.fn().mockResolvedValue([]),
      getDietPlanRules: vi.fn().mockResolvedValue([]),
      getFoodTypes: vi.fn().mockResolvedValue([]),
      getProducts: vi.fn().mockResolvedValue([]),
      importDietPlanJson: vi.fn().mockResolvedValue({
        plan: { id: 'p1', name: 'Med', isActive: true },
        rules: [],
        foodTypes: [],
      }),
    };

    await TestBed.configureTestingModule({
      imports: [DietPlanModalComponent],
      providers: [
        { provide: ApiService, useValue: mockApi },
        { provide: DialogRef, useValue: { close: vi.fn() } },
        { provide: DIALOG_DATA, useValue: null },
      ],
    }).compileComponents();
  });

  it('loads data, switches to templates when empty, and imports a template', async () => {
    const fixture = TestBed.createComponent(DietPlanModalComponent);
    const comp = fixture.componentInstance;
    await comp.loadAll();
    fixture.detectChanges();

    expect(comp.activeTab()).toBe('templates');

    await comp.onTemplateImported(MEDITERRANEAN_DIET_TEMPLATE);
    expect(mockApi['importDietPlanJson']).toHaveBeenCalledWith(MEDITERRANEAN_DIET_TEMPLATE, true);
    expect(comp.activeTab()).toBe('rules');
  });
});
