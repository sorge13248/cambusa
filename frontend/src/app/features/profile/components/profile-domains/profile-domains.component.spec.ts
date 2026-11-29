import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { Dialog, DialogModule } from '@angular/cdk/dialog';
import { of } from 'rxjs';
import { ProfileDomainsComponent } from './profile-domains.component.js';
import { ApiService } from '../../../../core/api.service.js';
import { SyncService } from '../../../../core/sync.service.js';

describe('ProfileDomainsComponent', () => {
  let component: ProfileDomainsComponent;
  let fixture: ComponentFixture<ProfileDomainsComponent>;
  let apiService: ApiService;
  let dialog: Dialog;

  const mockStores = [
    { id: 's1', name: 'Coop', description: 'Local supermarket', householdId: 'h1', createdAt: '', updatedAt: '' },
  ];

  const mockAisles = [
    { id: 'a1', storeId: 's1', name: 'Produce', sortOrder: 1, householdId: 'h1', createdAt: '', updatedAt: '' },
    { id: 'a2', storeId: 's1', name: 'Dairy', sortOrder: 2, householdId: 'h1', createdAt: '', updatedAt: '' },
  ];

  const mockLocations = [
    { id: 'l1', name: 'Pantry', description: 'Dry goods', isFreezer: false, householdId: 'h1', active: true },
  ];

  const mockUnits = [
    { id: 'u1', name: 'Bottle', namePlural: 'Bottles', description: 'Liquid container', householdId: 'h1', active: true },
  ];

  const mockGroups = [
    { id: 'g1', name: 'Dairy', description: 'Milk & cheese', householdId: 'h1', active: true },
  ];

  const mockSyncService = {
    onSyncCompleted: signal(0),
  };

  beforeEach(async () => {
    mockSyncService.onSyncCompleted.set(0);
    await TestBed.configureTestingModule({
      imports: [ProfileDomainsComponent, DialogModule],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: SyncService, useValue: mockSyncService },
        {
          provide: ApiService,
          useValue: {
            getStores: vi.fn().mockResolvedValue(mockStores),
            createStore: vi.fn().mockResolvedValue({ id: 's2', name: 'Esselunga' }),
            updateStore: vi.fn().mockResolvedValue({ id: 's1', name: 'Coop Superstore' }),
            deleteStore: vi.fn().mockResolvedValue(undefined),
            getStoreAisles: vi.fn().mockResolvedValue(mockAisles),
            createAisle: vi.fn().mockResolvedValue({ id: 'a3', storeId: 's1', name: 'Bakery', sortOrder: 3 }),
            updateAisle: vi.fn().mockResolvedValue({ id: 'a1', storeId: 's1', name: 'Fresh Produce' }),
            deleteAisle: vi.fn().mockResolvedValue(undefined),
            reorderStoreAisles: vi.fn().mockResolvedValue([]),
            getProductCustomFields: vi.fn().mockResolvedValue([]),
            createProductCustomField: vi.fn().mockResolvedValue({
              id: 'cf1',
              householdId: 'h1',
              name: 'Calories',
              description: 'kcal per 100g',
              placeholder: 'e.g. 250',
              type: 'int',
              defaultValue: '0',
              sortOrder: 1,
            }),
            updateProductCustomField: vi.fn().mockResolvedValue({}),
            deleteProductCustomField: vi.fn().mockResolvedValue(undefined),
            reorderProductCustomFields: vi.fn().mockResolvedValue([]),
            getLocations: vi.fn().mockResolvedValue(mockLocations),
            createLocation: vi.fn().mockResolvedValue({ id: 'l2', name: 'Freezer', isFreezer: true }),
            updateLocation: vi.fn().mockResolvedValue({ id: 'l1', name: 'Main Pantry', isFreezer: false }),
            deleteLocation: vi.fn().mockResolvedValue(undefined),
            getUnits: vi.fn().mockResolvedValue(mockUnits),
            createUnit: vi.fn().mockResolvedValue({ id: 'u2', name: 'Pack', namePlural: 'Packs' }),
            updateUnit: vi.fn().mockResolvedValue({ id: 'u1', name: 'Glass Bottle', namePlural: 'Glass Bottles' }),
            deleteUnit: vi.fn().mockResolvedValue(undefined),
            getGroups: vi.fn().mockResolvedValue(mockGroups),
            createGroup: vi.fn().mockResolvedValue({ id: 'g2', name: 'Beverages' }),
            updateGroup: vi.fn().mockResolvedValue({ id: 'g1', name: 'Dairy & Eggs' }),
            deleteGroup: vi.fn().mockResolvedValue(undefined),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ProfileDomainsComponent);
    component = fixture.componentInstance;
    apiService = TestBed.inject(ApiService);
    dialog = TestBed.inject(Dialog);
    fixture.detectChanges();
  });

  it('should create and load stores on init', async () => {
    expect(component).toBeTruthy();
    await fixture.whenStable();
    expect(apiService.getStores).toHaveBeenCalled();
    expect(component.stores().length).toBe(1);
    expect(component.selectedAisleStoreId()).toBe('s1');
  });

  it('should create new store', async () => {
    component.openAddStoreModal();
    expect(component.isStoreModalOpen()).toBe(true);

    component.storeName.set('Esselunga');
    component.storeDescription.set('Downtown');

    await component.saveStore();

    expect(apiService.createStore).toHaveBeenCalledWith({
      name: 'Esselunga',
      description: 'Downtown',
    });
    expect(component.isStoreModalOpen()).toBe(false);
  });

  it('should add aisle to selected store', async () => {
    component.selectedAisleStoreId.set('s1');
    component.newAisleName.set('Bakery');

    await component.addAisle();

    expect(apiService.createAisle).toHaveBeenCalledWith('s1', { name: 'Bakery' });
    expect(component.currentStoreAisles().some((a) => a.name === 'Bakery')).toBe(true);
    expect(component.newAisleName()).toBe('');
  });

  it('should delete store when confirmed', async () => {
    vi.spyOn(dialog, 'open').mockReturnValue({
      closed: of(true),
    } as any);

    await component.deleteStore('s1');

    expect(apiService.deleteStore).toHaveBeenCalledWith('s1');
  });

  it('sorts stores alphabetically and aisles numerically by sortOrder', async () => {
    vi.spyOn(apiService, 'getStores').mockResolvedValue([
      { id: 's2', name: 'Zeta', description: null, householdId: 'h1', active: true } as any,
      { id: 's1', name: 'aldi', description: null, householdId: 'h1', active: true } as any,
    ]);
    vi.spyOn(apiService, 'getStoreAisles').mockResolvedValue([
      { id: 'a10', storeId: 's1', name: 'Ten', sortOrder: 10, householdId: 'h1' } as any,
      { id: 'a2', storeId: 's1', name: 'Two', sortOrder: 2, householdId: 'h1' } as any,
      { id: 'a1', storeId: 's1', name: 'One', sortOrder: 1, householdId: 'h1' } as any,
    ]);

    await component.loadStores();
    expect(component.stores().map((s) => s.name)).toEqual(['aldi', 'Zeta']);

    await component.loadStoreAisles('s1');
    expect(component.currentStoreAisles().map((a) => a.sortOrder)).toEqual([1, 2, 10]);
  });

  it('reloads stores when sync completes', async () => {
    await fixture.whenStable();
    vi.clearAllMocks();

    mockSyncService.onSyncCompleted.update((c) => c + 1);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(apiService.getStores).toHaveBeenCalled();
    expect(apiService.getLocations).toHaveBeenCalled();
    expect(apiService.getUnits).toHaveBeenCalled();
    expect(apiService.getGroups).toHaveBeenCalled();
  });

  it('should create, update, and delete a location', async () => {
    component.openAddLocationModal();
    component.locationName.set('Chest Freezer');
    component.locationDescription.set('Garage');
    component.locationIsFreezer.set(true);
    await component.saveLocation();

    expect(apiService.createLocation).toHaveBeenCalledWith({
      name: 'Chest Freezer',
      description: 'Garage',
      isFreezer: true,
    });
    expect(component.isLocationModalOpen()).toBe(false);

    component.openEditLocationModal(mockLocations[0] as any);
    component.locationName.set('Main Pantry');
    await component.saveLocation();
    expect(apiService.updateLocation).toHaveBeenCalledWith('l1', {
      name: 'Main Pantry',
      description: 'Dry goods',
      isFreezer: false,
    });

    vi.spyOn(dialog, 'open').mockReturnValue({ closed: of(true) } as any);
    await component.deleteLocation('l1');
    expect(apiService.deleteLocation).toHaveBeenCalledWith('l1');
  });

  it('should create, update, and delete a quantity unit', async () => {
    component.openAddUnitModal();
    component.unitName.set('Pack');
    component.unitNamePlural.set('Packs');
    component.unitDescription.set('Multi-pack');
    await component.saveUnit();

    expect(apiService.createUnit).toHaveBeenCalledWith({
      name: 'Pack',
      namePlural: 'Packs',
      description: 'Multi-pack',
    });
    expect(component.isUnitModalOpen()).toBe(false);

    component.openEditUnitModal(mockUnits[0] as any);
    component.unitName.set('Glass Bottle');
    await component.saveUnit();
    expect(apiService.updateUnit).toHaveBeenCalledWith('u1', {
      name: 'Glass Bottle',
      namePlural: 'Bottles',
      description: 'Liquid container',
    });

    vi.spyOn(dialog, 'open').mockReturnValue({ closed: of(true) } as any);
    await component.deleteUnit('u1');
    expect(apiService.deleteUnit).toHaveBeenCalledWith('u1');
  });

  it('should create, update, and delete a product group', async () => {
    component.openAddGroupModal();
    component.groupName.set('Beverages');
    component.groupDescription.set('Drinks');
    await component.saveGroup();

    expect(apiService.createGroup).toHaveBeenCalledWith({
      name: 'Beverages',
      description: 'Drinks',
    });
    expect(component.isGroupModalOpen()).toBe(false);

    component.openEditGroupModal(mockGroups[0] as any);
    component.groupName.set('Dairy & Eggs');
    await component.saveGroup();
    expect(apiService.updateGroup).toHaveBeenCalledWith('g1', {
      name: 'Dairy & Eggs',
      description: 'Milk & cheese',
    });

    vi.spyOn(dialog, 'open').mockReturnValue({ closed: of(true) } as any);
    await component.deleteGroup('g1');
    expect(apiService.deleteGroup).toHaveBeenCalledWith('g1');
  });

  it('renders pantry and products filter links for stores, aisles, locations, and product groups', async () => {
    await fixture.whenStable();
    fixture.detectChanges();

    const getLinks = () =>
      Array.from(fixture.nativeElement.querySelectorAll('a.btn-icon-link') as NodeListOf<HTMLAnchorElement>).map((a) =>
        a.getAttribute('href'),
      );

    expect(getLinks()).toContain('/pantry?store=s1');
    expect(getLinks()).toContain('/products?store=s1');

    component.activeDomainTab.set('aisles');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(getLinks()).toContain('/pantry?store=s1&aisle=Produce');
    expect(getLinks()).toContain('/products?store=s1&aisle=Produce');

    component.activeDomainTab.set('locations');
    fixture.detectChanges();
    expect(getLinks()).toContain('/pantry?location=l1');
    expect(getLinks()).toContain('/products?location=l1');

    component.activeDomainTab.set('groups');
    fixture.detectChanges();
    expect(getLinks()).toContain('/pantry?group=g1');
    expect(getLinks()).toContain('/products?group=g1');
  });
});
