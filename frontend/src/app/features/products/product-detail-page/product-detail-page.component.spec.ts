import { ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { ProductDetailPageComponent } from './product-detail-page.component.js';
import { ApiService } from '../../../core/api.service.js';
import { buildProductInfoActions } from '../product-info-modal/product-info-actions.js';

describe('ProductDetailPageComponent', () => {
  let component: ProductDetailPageComponent;
  let fixture: ComponentFixture<ProductDetailPageComponent>;
  let paramMap$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  const mockProduct = {
    id: 'p1',
    name: 'Olive Oil',
    householdId: 'h1',
    description: 'Cold-pressed extra virgin olive oil.',
    pictureFileNames: [],
    barcodes: [],
    productGroupId: 'g1',
    defaultLocationId: 'l1',
    quStockId: 'u1',
    minStockAmount: 1,
    dueType: 'best_before',
    defaultBestBeforeDays: 365,
    cannotBeFrozen: false,
    active: true,
  } as any;

  const mockApiService = {
    getProducts: vi.fn().mockResolvedValue([mockProduct]),
    getProduct: vi.fn().mockResolvedValue(mockProduct),
    getGroups: vi.fn().mockResolvedValue([{ id: 'g1', name: 'Pantry Staples', householdId: 'h1' }]),
    getLocations: vi.fn().mockResolvedValue([{ id: 'l1', name: 'Cupboard', isFreezer: false, householdId: 'h1' }]),
    getUnits: vi.fn().mockResolvedValue([{ id: 'u1', name: 'L', householdId: 'h1' }]),
    getStores: vi.fn().mockResolvedValue([{ id: 's1', name: 'SuperMart', householdId: 'h1' }]),
    getProductStores: vi.fn().mockResolvedValue([]),
    getMealieStatus: vi.fn().mockResolvedValue({ configured: false }),
    getProductCustomFields: vi.fn().mockResolvedValue([]),
    getFoodTypes: vi.fn().mockResolvedValue([]),
    getProductRatings: vi.fn().mockResolvedValue({
      productId: 'p1',
      memberCount: 1,
      myRating: null,
      otherMembersRatings: [],
    }),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    paramMap$ = new BehaviorSubject(convertToParamMap({ id: 'p1' }));

    await TestBed.configureTestingModule({
      imports: [ProductDetailPageComponent],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { paramMap: paramMap$.asObservable() },
        },
        { provide: ApiService, useValue: mockApiService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ProductDetailPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('should load the product and reuse ProductInfoModalComponent in page mode with shared titlebar buttons', async () => {
    await component.loadProduct('p1');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(component.isLoading()).toBe(false);
    expect(component.notFound()).toBe(false);
    expect(component.modalData()?.product?.id).toBe('p1');

    const modalEl = el.querySelector('app-product-info-modal');
    expect(modalEl).toBeTruthy();
    expect(modalEl?.classList.contains('is-page')).toBe(true);
    expect(el.querySelector('.product-title')?.textContent).toContain('Olive Oil');

    const expectedActions = buildProductInfoActions({ hasProduct: true, shareState: 'idle' });
    const renderedButtons = el.querySelectorAll('.info-topbar .topbar-actions .topbar-btn');
    expect(renderedButtons.length).toBe(expectedActions.length);
    expect(el.querySelector('.info-topbar .modal-close-btn')).toBeFalsy();
  });

  it('should render not found state when product does not exist', async () => {
    mockApiService.getProducts.mockResolvedValueOnce([]);
    mockApiService.getProduct.mockRejectedValueOnce(new Error('Not found'));

    paramMap$.next(convertToParamMap({ id: 'missing-id' }));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.notFound()).toBe(true);
    expect(fixture.nativeElement.querySelector('.state-error')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('app-product-info-modal')).toBeFalsy();
  });

  it('should navigate to the new product URL when a duplicate is saved', () => {
    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    component.onProductSaved({ product: { ...mockProduct, id: 'p2', name: 'Copy of Olive Oil' }, isNew: true });
    expect(navSpy).toHaveBeenCalledWith(['/products', 'p2']);
  });
});
