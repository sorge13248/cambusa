import { signal } from '@angular/core';
import { Dialog } from '@angular/cdk/dialog';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiService } from '../../../../core/api.service.js';
import { AuthService } from '../../../../core/auth.service.js';
import { SyncService } from '../../../../core/sync.service.js';
import { ProfileDietPlanComponent } from './profile-diet-plan.component.js';

describe('ProfileDietPlanComponent', () => {
  let mockApi: Record<string, ReturnType<typeof vi.fn>>;

  beforeEach(async () => {
    mockApi = {
      getDietPlans: vi.fn().mockResolvedValue([
        {
          id: 'p1',
          householdId: 'h1',
          userId: 'u1',
          name: 'Mediterranean Diet',
          description: null,
          templateKey: 'mediterranean',
          sourceUrl: null,
          isActive: true,
        },
      ]),
      getDietPlanRules: vi.fn().mockResolvedValue([
        {
          id: 'r1',
          householdId: 'h1',
          userId: 'u1',
          dietPlanId: 'p1',
          foodTypeId: 'ft1',
          period: 'day',
          minCount: 3,
          maxCount: null,
          notes: null,
          sortOrder: 1,
        },
      ]),
      getFoodTypes: vi.fn().mockResolvedValue([
        { id: 'ft1', householdId: 'h1', key: 'vegetables', name: 'Vegetables', color: '#22c55e', sortOrder: 1 },
      ]),
      getProducts: vi.fn().mockResolvedValue([
        { id: 'prod1', name: 'Spinach', foodTypeId: 'ft1', parentProductId: null, active: true },
      ]),
      setActiveDietPlan: vi.fn().mockResolvedValue([]),
    };

    await TestBed.configureTestingModule({
      imports: [ProfileDietPlanComponent],
      providers: [
        { provide: ApiService, useValue: mockApi },
        { provide: AuthService, useValue: { activeHouseholdId: signal('h1') } },
        { provide: SyncService, useValue: { onSyncCompleted: signal(0) } },
        { provide: Dialog, useValue: { open: vi.fn() } },
      ],
    }).compileComponents();
  });

  it('loads summary counts and toggles active personal plan', async () => {
    const fixture = TestBed.createComponent(ProfileDietPlanComponent);
    const comp = fixture.componentInstance;
    await comp.loadData();
    fixture.detectChanges();

    expect(comp.activePlan()?.name).toBe('Mediterranean Diet');
    expect(comp.activePlanRuleCount()).toBe(1);
    expect(comp.classifiedProductsCount()).toBe(1);

    await comp.onActivePlanChanged(null);
    expect(mockApi['setActiveDietPlan']).toHaveBeenCalledWith(null);
  });
});
