import { ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { of } from 'rxjs';
import { Dialog } from '@angular/cdk/dialog';
import { ProductDetailViewComponent, ProductEditorModalData } from './product-detail-view.component.js';
import { ApiService } from '../../../core/api.service.js';

describe('ProductDetailViewComponent', () => {
  let component: ProductDetailViewComponent;
  let fixture: ComponentFixture<ProductDetailViewComponent>;

  const mockDialog = {
    open: vi.fn(),
  };

  const mockApiService = {
    createProduct: vi.fn().mockResolvedValue({ id: 'p1', name: 'New Product' }),
    updateProduct: vi.fn().mockResolvedValue({ id: 'p1', name: 'Updated Product' }),
    getProduct: vi.fn().mockResolvedValue({ id: 'p1', name: 'Updated Product' }),
    getProductStores: vi.fn().mockResolvedValue([]),
    uploadProductPicture: vi.fn().mockResolvedValue({ fileName: 'pic1.webp' }),
    rotateProductPicture: vi.fn().mockResolvedValue(undefined),
    deleteProductPicture: vi.fn().mockResolvedValue(undefined),
    reorderProductPictures: vi.fn().mockResolvedValue(undefined),
    setProductStore: vi.fn().mockResolvedValue(undefined),
    getAisles: vi.fn().mockResolvedValue([]),
    getProductCustomFields: vi.fn().mockResolvedValue([
      {
        id: 'cf1',
        householdId: 'h1',
        name: 'Origin',
        description: 'Country of origin',
        placeholder: 'e.g. Italy',
        type: 'string',
        defaultValue: 'Italy',
        sortOrder: 1,
      },
      {
        id: 'cf2',
        householdId: 'h1',
        name: 'Organic',
        description: null,
        placeholder: null,
        type: 'boolean',
        defaultValue: 'false',
        sortOrder: 2,
      },
    ]),
    getMealieStatus: vi.fn().mockResolvedValue({ configured: true, mealieUrl: 'https://mealie.local' }),
  };

  const mockData: ProductEditorModalData = {
    product: {
      id: 'p1',
      name: 'Olive Oil',
      householdId: 'h1',
      barcodes: ['800123'],
      pictureFileNames: [],
      mealieFoods: [],
      mealieRecipes: [],
    } as any,
    allProducts: [
      {
        id: 'p2',
        name: 'Parent Product',
        hierarchyPath: 'Parent Product',
        mealieFoods: [{ id: 'f-parent', name: 'Parent Food' }],
        mealieRecipes: [{ id: 'r-parent', slug: 'parent-recipe', name: 'Parent Recipe' }],
      } as any,
    ],
    productGroups: [],
    locations: [],
    units: [],
    stores: [],
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    await TestBed.configureTestingModule({
      imports: [ProductDetailViewComponent],
      providers: [
        { provide: Dialog, useValue: mockDialog },
        { provide: ApiService, useValue: mockApiService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ProductDetailViewComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('data', mockData);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('should render in edit mode with enabled inputs and custom field defaults', () => {
    const nameInput = fixture.nativeElement.querySelector('input[type="text"]') as HTMLInputElement;
    expect(nameInput.disabled).toBe(false);
    expect(component.customFieldDefinitions().length).toBe(2);
    expect(component.customFieldValues['cf1']).toBe('Italy');
    expect(component.customFieldValues['cf2']).toBe(false);
  });

  it('should save product including customFields and emit saved event', async () => {
    const savedSpy = vi.fn();
    component.saved.subscribe(savedSpy);

    component.formProduct.name = 'Updated Olive Oil';
    component.customFieldValues['cf1'] = 'Spain';
    component.customFieldValues['cf2'] = true;
    await component.saveProduct();

    expect(mockApiService.updateProduct).toHaveBeenCalledWith(
      'p1',
      expect.objectContaining({
        name: 'Updated Olive Oil',
        customFields: { cf1: 'Spain', cf2: true },
      }),
    );
    expect(savedSpy).toHaveBeenCalledWith({
      product: expect.objectContaining({ id: 'p1' }),
      isNew: false,
    });
  });

  it('should confirm before cancelling if dirty', async () => {
    component.formProduct.name = 'Changed Name';
    mockDialog.open.mockReturnValue({ closed: of(true) });
    const cancelSpy = vi.fn();
    component.cancelled.subscribe(cancelSpy);

    await component.cancel();
    expect(mockDialog.open).toHaveBeenCalled();
    expect(cancelSpy).toHaveBeenCalled();
  });

  it('should rotate existing and new photos by 90 degrees and persist rotations on save', async () => {
    const fakeFile = new File(['img'], 'camera.jpg', { type: 'image/jpeg' });
    component.photos.set([
      { fileName: 'existing.webp', url: '/api/products/pictures/existing.webp', isNew: false },
      { file: fakeFile, url: 'blob:camera', isNew: true },
    ]);

    component.rotatePhoto(0);
    component.rotatePhoto(1);
    component.rotatePhoto(1);

    expect(component.photos()[0].rotation).toBe(90);
    expect(component.photos()[1].rotation).toBe(180);

    await component.saveProduct();

    expect(mockApiService.uploadProductPicture).toHaveBeenCalledWith('p1', fakeFile, 180);
    expect(mockApiService.rotateProductPicture).toHaveBeenCalledWith('p1', 'existing.webp', 90);
    expect(mockApiService.reorderProductPictures).toHaveBeenCalledWith('p1', ['existing.webp', 'pic1.webp']);
  });

  it('should pre-fill all fields and photos from duplicateFrom with "Copy of <name>" and create a new product on save', async () => {
    mockApiService.createProduct.mockResolvedValue({
      id: 'p-copy',
      name: 'Copy of Olive Oil',
      pictureFileNames: ['oil-1.webp'],
      householdId: 'h1',
    });
    mockApiService.getProduct.mockResolvedValue({
      id: 'p-copy',
      name: 'Copy of Olive Oil',
      pictureFileNames: ['oil-1.webp'],
      householdId: 'h1',
    });

    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [ProductDetailViewComponent],
      providers: [
        { provide: Dialog, useValue: mockDialog },
        { provide: ApiService, useValue: mockApiService },
      ],
    }).compileComponents();

    const dupFixture = TestBed.createComponent(ProductDetailViewComponent);
    dupFixture.componentRef.setInput('data', {
      product: null,
      duplicateFrom: {
        id: 'p1',
        name: 'Olive Oil',
        description: 'Cold pressed',
        pictureFileNames: ['oil-1.webp'],
        barcodes: ['12345'],
        minStockAmount: 2,
        householdId: 'h1',
        stores: [],
      } as any,
      allProducts: [],
      productGroups: [],
      locations: [],
      units: [],
      stores: [],
    });
    dupFixture.detectChanges();
    await dupFixture.whenStable();

    const dupComp = dupFixture.componentInstance;
    expect(dupComp.formProduct.name).toBe('Copy of Olive Oil');
    expect(dupComp.formProduct.description).toBe('Cold pressed');
    expect(dupComp.barcodes()).toEqual(['12345']);
    expect(dupComp.photos().map((p) => p.fileName)).toEqual(['oil-1.webp']);
    expect(dupComp.isDirty()).toBe(false);

    const savedSpy = vi.fn();
    dupComp.saved.subscribe(savedSpy);

    await dupComp.saveProduct();

    expect(mockApiService.createProduct).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Copy of Olive Oil',
        pictureFileNames: ['oil-1.webp'],
        barcodes: ['12345'],
      }),
    );
    expect(mockApiService.deleteProductPicture).not.toHaveBeenCalled();
    expect(savedSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        isNew: true,
        product: expect.objectContaining({ id: 'p-copy' }),
      }),
    );
  });
});
