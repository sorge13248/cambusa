import { HttpClient, HttpHeaders } from '@angular/common/http';
import { inject, Injectable, Injector, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  AdminBackupFileDto,
  AdminBackupResultDto,
  AdminRestoreResultDto,
  AdminUserDto,
  Aisle,
  CliPromptDefinition,
  CreatedApiKeyDto,
  DietPlan,
  DietPlanJsonV1,
  DietPlanRule,
  DietRulePeriod,
  FoodType,
  HouseholdInvitationDto,
  HouseholdMemberDto,
  Location,
  MealPlanEntry,
  MealSet,
  MealSlot,
  MealSlotEmailConfig,
  MealieFoodSummary,
  MealieProductRecipesResponse,
  MealieRecipeSummary,
  MealieTestResultDto,
  MissingProduct,
  NextResponseDto,
  Product,
  ProductCustomField,
  ProductGroup,
  ProductMemberRatingDto,
  ProductRatingsResponseDto,
  ProductRatingSyncDto,
  ProductStore,
  QuantityUnit,
  ReceivedInvitationDto,
  SavedFilter,
  ShoppingList,
  ShoppingListItem,
  StockHistory,
  StockHistoryAction,
  StockHistoryDetails,
  StockItem,
  Store,
  User,
  UserHouseholdSummary,
  UserSettingsDto,
  ProfileDataDto,
} from './models.js';
import { AuthService } from './auth.service.js';
import { OfflineStorageService } from './offline-storage.service.js';
import { compareByName, compareByNumericOrder } from './sorting.utils.js';
import { normalizeFoodTypeKey } from './diet-plan-schema.js';
import { STANDARD_FOOD_TYPES } from './diet-plan-templates.js';
import { SyncService } from './sync.service.js';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly storage = inject(OfflineStorageService);
  private readonly injector = inject(Injector);

  readonly activeHouseholdId = signal<string | null>(null);
  private readonly productsDetailFetchedForHouseholds = new Set<string>();
  private readonly productsDetailInFlight = new Map<string, Promise<void>>();
  private readonly pendingProductDeleteIds = new Set<string>();
  private readonly inFlightProductDeletePromises = new Set<Promise<void>>();

  private get syncService(): SyncService {
    return this.injector.get(SyncService);
  }

  private get authService(): AuthService {
    return this.injector.get(AuthService);
  }

  private get headers(): HttpHeaders {
    let h = new HttpHeaders();
    const hhId = this.activeHouseholdId();
    if (hhId) {
      h = h.set('x-household-id', hhId);
    }
    return h;
  }

  private get options() {
    return {
      headers: this.headers,
      withCredentials: true,
    };
  }

  // Auth & Profile
  getMe(): Promise<{
    user: User;
    households: UserHouseholdSummary[];
    activeHouseholdId: string | null;
    pendingInvitationsCount: number;
  }> {
    return firstValueFrom(
      this.http.get<{
        user: User;
        households: UserHouseholdSummary[];
        activeHouseholdId: string | null;
        pendingInvitationsCount: number;
      }>('/api/auth/me', { withCredentials: true }),
    );
  }

  logout(): Promise<{ loggedOut: boolean }> {
    return firstValueFrom(this.http.post<{ loggedOut: boolean }>('/api/auth/logout', {}, { withCredentials: true }));
  }

  refresh(): Promise<{ refreshed: boolean; expiresIn?: number }> {
    return firstValueFrom(
      this.http.post<{ refreshed: boolean; expiresIn?: number }>('/api/auth/refresh', {}, { withCredentials: true }),
    );
  }

  // Households
  getHouseholds(): Promise<UserHouseholdSummary[]> {
    return firstValueFrom(this.http.get<UserHouseholdSummary[]>('/api/households', this.options));
  }

  createHousehold(name: string): Promise<any> {
    return firstValueFrom(this.http.post('/api/households', { name }, this.options));
  }

  updateHousehold(id: string, name: string): Promise<any> {
    return firstValueFrom(this.http.put(`/api/households/${id}`, { name }, this.options));
  }

  deleteHousehold(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`/api/households/${id}`, this.options));
  }

  async getHouseholdMembers(householdId: string): Promise<HouseholdMemberDto[]> {
    try {
      const members = await firstValueFrom(
        this.http.get<HouseholdMemberDto[]>(`/api/households/${householdId}/members`, this.options),
      );
      await this.storage.setMeta(`household_members_${householdId}`, members);
      return members;
    } catch (err) {
      const cached = await this.storage.getMeta(`household_members_${householdId}`);
      if (Array.isArray(cached)) {
        return cached;
      }
      throw err;
    }
  }

  sendInvitation(householdId: string, email: string): Promise<HouseholdInvitationDto> {
    return firstValueFrom(
      this.http.post<HouseholdInvitationDto>(`/api/households/${householdId}/invitations`, { email }, this.options),
    );
  }

  getSentInvitations(householdId: string): Promise<HouseholdInvitationDto[]> {
    return firstValueFrom(
      this.http.get<HouseholdInvitationDto[]>(`/api/households/${householdId}/invitations`, this.options),
    );
  }

  revokeInvitation(householdId: string, invitationId: string): Promise<any> {
    return firstValueFrom(
      this.http.delete(`/api/households/${householdId}/invitations/${invitationId}`, this.options),
    );
  }

  getReceivedInvitations(): Promise<ReceivedInvitationDto[]> {
    return firstValueFrom(
      this.http.get<ReceivedInvitationDto[]>('/api/households/invitations/received', this.options),
    );
  }

  respondToInvitation(invitationId: string, accept: boolean): Promise<any> {
    return firstValueFrom(
      this.http.post(`/api/households/invitations/${invitationId}/respond`, { accept }, this.options),
    );
  }

  // Catalogs: Units, Groups, Locations, Stores
  private async getCatalogItems<K extends 'units' | 'groups' | 'locations' | 'stores'>(
    key: K,
    endpoint: string,
  ): Promise<
    K extends 'units'
      ? QuantityUnit[]
      : K extends 'groups'
        ? ProductGroup[]
        : K extends 'locations'
          ? Location[]
          : Store[]
  > {
    const hhId = this.activeHouseholdId() || undefined;
    const isOnline = typeof navigator === 'undefined' || navigator.onLine;
    if (hhId) {
      const isHydrated = await this.syncService.isHouseholdHydrated(hhId);
      const cat = await this.storage.getCatalogs(hhId);
      if (isHydrated && cat[key].length > 0) {
        this.syncService.sync().catch(() => {});
        return [...cat[key]].sort(compareByName) as any;
      }
      await this.syncService.sync().catch(() => {});
      const ref = await this.storage.getCatalogs(hhId);
      const nowHydrated = await this.syncService.isHouseholdHydrated(hhId);
      if (nowHydrated || (!isOnline && ref[key].length > 0)) {
        return [...ref[key]].sort(compareByName) as any;
      }
    }
    try {
      const items = await firstValueFrom(this.http.get<any[]>(endpoint, this.options));
      const sorted = [...items].sort(compareByName);
      await this.storage.saveCatalogs(hhId || 'default', { [key]: sorted }, { replace: true });
      return sorted as any;
    } catch {
      if (hhId) {
        const fallback = await this.storage.getCatalogs(hhId);
        return [...fallback[key]].sort(compareByName) as any;
      }
      return [] as any;
    }
  }

  getUnits(): Promise<QuantityUnit[]> {
    return this.getCatalogItems('units', '/api/catalogs/units');
  }

  getQuantityUnits(): Promise<QuantityUnit[]> {
    return this.getUnits();
  }

  async createUnit(data: Partial<QuantityUnit>): Promise<QuantityUnit> {
    const id = data.id || `unit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const hhId = this.activeHouseholdId() || 'default';
    const unit: QuantityUnit = {
      id,
      name: data.name || 'unit',
      namePlural: data.namePlural ?? null,
      description: data.description ?? null,
      active: data.active ?? true,
    } as QuantityUnit;
    const cat = await this.storage.getCatalogs(hhId);
    await this.storage.saveCatalogs(hhId, { units: [...cat.units, unit] });
    await this.storage.enqueue({ entity: 'catalog', action: 'create', payload: { type: 'unit', ...unit } });
    this.syncService.sync().catch(() => {});
    return unit;
  }

  async updateUnit(id: string, data: Partial<QuantityUnit>): Promise<QuantityUnit> {
    const hhId = this.activeHouseholdId() || 'default';
    const cat = await this.storage.getCatalogs(hhId);
    const updated = cat.units.map((u) => (u.id === id ? { ...u, ...data } : u));
    await this.storage.saveCatalogs(hhId, { units: updated });
    await this.storage.enqueue({ entity: 'catalog', action: 'update', payload: { type: 'unit', id, ...data } });
    await this.invalidateDashboardCache(hhId);
    this.syncService.sync().catch(() => {});
    return updated.find((u) => u.id === id) || ({ id, ...data } as any);
  }

  async deleteUnit(id: string): Promise<void> {
    const hhId = this.activeHouseholdId() || 'default';
    await this.storage.removeCatalogItem(hhId, 'unit', id);
    await this.storage.enqueue({ entity: 'catalog', action: 'delete', payload: { type: 'unit', id } });
    await this.invalidateDashboardCache(hhId);
    this.syncService.sync().catch(() => {});
  }

  getGroups(): Promise<ProductGroup[]> {
    return this.getCatalogItems('groups', '/api/catalogs/groups');
  }

  getProductGroups(): Promise<ProductGroup[]> {
    return this.getGroups();
  }

  async createGroup(data: Partial<ProductGroup>): Promise<ProductGroup> {
    const id = data.id || `group-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const hhId = this.activeHouseholdId() || 'default';
    const group: ProductGroup = {
      id,
      name: data.name || 'group',
      description: data.description ?? null,
      active: data.active ?? true,
    } as ProductGroup;
    const cat = await this.storage.getCatalogs(hhId);
    await this.storage.saveCatalogs(hhId, { groups: [...cat.groups, group] });
    await this.storage.enqueue({ entity: 'catalog', action: 'create', payload: { type: 'group', ...group } });
    this.syncService.sync().catch(() => {});
    return group;
  }

  async updateGroup(id: string, data: Partial<ProductGroup>): Promise<ProductGroup> {
    const hhId = this.activeHouseholdId() || 'default';
    const cat = await this.storage.getCatalogs(hhId);
    const updated = cat.groups.map((g) => (g.id === id ? { ...g, ...data } : g));
    await this.storage.saveCatalogs(hhId, { groups: updated });
    await this.storage.enqueue({ entity: 'catalog', action: 'update', payload: { type: 'group', id, ...data } });
    this.syncService.sync().catch(() => {});
    return updated.find((g) => g.id === id) || ({ id, ...data } as any);
  }

  async deleteGroup(id: string): Promise<void> {
    const hhId = this.activeHouseholdId() || 'default';
    await this.storage.removeCatalogItem(hhId, 'group', id);
    await this.storage.enqueue({ entity: 'catalog', action: 'delete', payload: { type: 'group', id } });
    this.syncService.sync().catch(() => {});
  }

  getLocations(): Promise<Location[]> {
    return this.getCatalogItems('locations', '/api/catalogs/locations');
  }

  async createLocation(data: Partial<Location>): Promise<Location> {
    const id = data.id || `loc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const hhId = this.activeHouseholdId() || 'default';
    const loc: Location = {
      id,
      name: data.name || 'location',
      description: data.description ?? null,
      isFreezer: data.isFreezer ?? false,
      active: data.active ?? true,
    } as Location;
    const cat = await this.storage.getCatalogs(hhId);
    await this.storage.saveCatalogs(hhId, { locations: [...cat.locations, loc] });
    await this.storage.enqueue({ entity: 'catalog', action: 'create', payload: { type: 'location', ...loc } });
    this.syncService.sync().catch(() => {});
    return loc;
  }

  async updateLocation(id: string, data: Partial<Location>): Promise<Location> {
    const hhId = this.activeHouseholdId() || 'default';
    const cat = await this.storage.getCatalogs(hhId);
    const updated = cat.locations.map((l) => (l.id === id ? { ...l, ...data } : l));
    await this.storage.saveCatalogs(hhId, { locations: updated });
    await this.storage.enqueue({ entity: 'catalog', action: 'update', payload: { type: 'location', id, ...data } });
    await this.invalidateDashboardCache(hhId);
    this.syncService.sync().catch(() => {});
    return updated.find((l) => l.id === id) || ({ id, ...data } as any);
  }

  async deleteLocation(id: string): Promise<void> {
    const hhId = this.activeHouseholdId() || 'default';
    await this.storage.removeCatalogItem(hhId, 'location', id);
    await this.storage.enqueue({ entity: 'catalog', action: 'delete', payload: { type: 'location', id } });
    await this.invalidateDashboardCache(hhId);
    this.syncService.sync().catch(() => {});
  }

  getStores(): Promise<Store[]> {
    return this.getCatalogItems('stores', '/api/catalogs/stores');
  }

  async createStore(data: Partial<Store>): Promise<Store> {
    const id = data.id || `store-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const hhId = this.activeHouseholdId() || 'default';
    const store: Store = { id, name: data.name || 'Store' } as Store;
    const cat = await this.storage.getCatalogs(hhId);
    await this.storage.saveCatalogs(hhId, { stores: [...cat.stores, store] });
    await this.storage.enqueue({ entity: 'catalog', action: 'create', payload: { type: 'store', ...store } });
    this.syncService.sync().catch(() => {});
    return store;
  }

  async updateStore(id: string, data: Partial<Store>): Promise<Store> {
    const hhId = this.activeHouseholdId() || 'default';
    const cat = await this.storage.getCatalogs(hhId);
    const updated = cat.stores.map((s) => (s.id === id ? { ...s, ...data } : s));
    await this.storage.saveCatalogs(hhId, { stores: updated });
    await this.storage.enqueue({ entity: 'catalog', action: 'update', payload: { type: 'store', id, ...data } });
    this.syncService.sync().catch(() => {});
    return updated.find((s) => s.id === id) || ({ id, ...data } as any);
  }

  async deleteStore(id: string): Promise<void> {
    const hhId = this.activeHouseholdId() || 'default';
    await this.storage.removeCatalogItem(hhId, 'store', id);
    await this.storage.enqueue({ entity: 'catalog', action: 'delete', payload: { type: 'store', id } });
    this.syncService.sync().catch(() => {});
  }

  // Product Custom Fields
  async getProductCustomFields(): Promise<ProductCustomField[]> {
    const hhId = this.activeHouseholdId() || undefined;
    const isOnline = typeof navigator === 'undefined' || navigator.onLine;
    if (hhId) {
      const isHydrated = await this.syncService.isHouseholdHydrated(hhId);
      const cat = await this.storage.getCatalogs(hhId);
      if (isHydrated && cat.customFields.length > 0) {
        this.syncService.sync().catch(() => {});
        return [...cat.customFields].sort(compareByNumericOrder);
      }
      await this.syncService.sync().catch(() => {});
      const ref = await this.storage.getCatalogs(hhId);
      const nowHydrated = await this.syncService.isHouseholdHydrated(hhId);
      if (nowHydrated || (!isOnline && ref.customFields.length > 0)) {
        return [...ref.customFields].sort(compareByNumericOrder);
      }
    }
    try {
      const items = await firstValueFrom(
        this.http.get<ProductCustomField[]>('/api/catalogs/custom-fields', this.options),
      );
      const sorted = [...items].sort(compareByNumericOrder);
      if (hhId) {
        await this.storage.saveCatalogs(hhId, { customFields: sorted }, { replace: true });
      }
      return sorted;
    } catch {
      if (hhId) {
        const cat = await this.storage.getCatalogs(hhId);
        return [...cat.customFields].sort(compareByNumericOrder);
      }
      return [];
    }
  }

  async createProductCustomField(data: Partial<ProductCustomField>): Promise<ProductCustomField> {
    const hhId = this.activeHouseholdId() || '';
    const cat = await this.storage.getCatalogs(hhId);
    const maxOrder = cat.customFields.reduce((max, f) => Math.max(max, f.sortOrder || 0), 0);
    const field: ProductCustomField = {
      id: data.id || `pcf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      householdId: hhId,
      name: (data.name || 'Custom Field').trim(),
      description: data.description?.trim() || null,
      placeholder: data.placeholder?.trim() || null,
      type: data.type || 'string',
      defaultValue: data.defaultValue !== undefined && data.defaultValue !== null ? String(data.defaultValue) : null,
      sortOrder: data.sortOrder ?? maxOrder + 1,
    };
    await this.storage.saveCatalogs(hhId, { customFields: [...cat.customFields, field] }, { replace: true });
    await this.storage.enqueue({
      entity: 'catalog',
      action: 'create',
      payload: { ...field, catalogType: 'custom_field' },
    });
    this.syncService.sync().catch(() => {});
    return field;
  }

  async updateProductCustomField(id: string, data: Partial<ProductCustomField>): Promise<ProductCustomField> {
    const hhId = this.activeHouseholdId() || '';
    const cat = await this.storage.getCatalogs(hhId);
    const existing = cat.customFields.find((f) => f.id === id);
    const merged: ProductCustomField = {
      ...(existing || {
        id,
        householdId: hhId,
        name: 'Custom Field',
        description: null,
        placeholder: null,
        type: 'string',
        defaultValue: null,
        sortOrder: 0,
      }),
      ...data,
      id,
      householdId: hhId,
    };
    const updatedList = cat.customFields.some((f) => f.id === id)
      ? cat.customFields.map((f) => (f.id === id ? merged : f))
      : [...cat.customFields, merged];
    await this.storage.saveCatalogs(hhId, { customFields: updatedList }, { replace: true });
    await this.storage.enqueue({
      entity: 'catalog',
      action: 'update',
      payload: { ...merged, catalogType: 'custom_field' },
    });
    this.syncService.sync().catch(() => {});
    return merged;
  }

  async deleteProductCustomField(id: string): Promise<void> {
    const hhId = this.activeHouseholdId() || '';
    const cat = await this.storage.getCatalogs(hhId);
    await this.storage.saveCatalogs(
      hhId,
      { customFields: cat.customFields.filter((f) => f.id !== id) },
      { replace: true },
    );
    await this.storage.enqueue({
      entity: 'catalog',
      action: 'delete',
      payload: { id, catalogType: 'product_custom_field' },
    });
    this.syncService.sync().catch(() => {});
  }

  async reorderProductCustomFields(fieldIds: string[]): Promise<ProductCustomField[]> {
    const hhId = this.activeHouseholdId() || '';
    const cat = await this.storage.getCatalogs(hhId);
    const fieldMap = new Map(cat.customFields.map((f) => [f.id, f]));
    const updated: ProductCustomField[] = [];
    for (let i = 0; i < fieldIds.length; i++) {
      const field = fieldMap.get(fieldIds[i]);
      if (field) {
        const nextField = { ...field, sortOrder: i + 1 };
        updated.push(nextField);
        await this.storage.enqueue({
          entity: 'catalog',
          action: 'update',
          payload: { ...nextField, catalogType: 'custom_field' },
        });
      }
    }
    if (updated.length > 0) {
      await this.storage.saveCatalogs(hhId, { customFields: updated }, { replace: true });
      this.syncService.sync().catch(() => {});
    }
    return updated.sort(compareByNumericOrder);
  }

  // Aisles
  async getAisles(storeId?: string): Promise<Aisle[]> {
    const hhId = this.activeHouseholdId() || 'default';
    const cacheKey = `aisles_${hhId}`;
    try {
      const params = storeId ? `?storeId=${encodeURIComponent(storeId)}` : '';
      const remote = await firstValueFrom(this.http.get<Aisle[]>(`/api/catalogs/aisles${params}`, this.options));
      const sortedRemote = [...remote].sort(compareByNumericOrder);
      if (!storeId) {
        await this.storage.setMeta(cacheKey, sortedRemote);
      } else {
        const existing = (await this.storage.getMeta(cacheKey)) as Aisle[] | null;
        if (Array.isArray(existing)) {
          const merged = [...existing.filter((a) => a.storeId !== storeId), ...sortedRemote].sort(compareByNumericOrder);
          await this.storage.setMeta(cacheKey, merged);
        } else {
          await this.storage.setMeta(cacheKey, sortedRemote);
        }
      }
      return sortedRemote;
    } catch {
      const cached = (await this.storage.getMeta(cacheKey)) as Aisle[] | null;
      if (Array.isArray(cached)) {
        const list = storeId ? cached.filter((a) => a.storeId === storeId) : cached;
        return [...list].sort(compareByNumericOrder);
      }
      return [];
    }
  }

  async getStoreAisles(storeId: string): Promise<Aisle[]> {
    const hhId = this.activeHouseholdId() || 'default';
    const cacheKey = `aisles_${hhId}`;
    try {
      const remote = await firstValueFrom(
        this.http.get<Aisle[]>(`/api/catalogs/stores/${storeId}/aisles`, this.options),
      );
      const sortedRemote = [...remote].sort(compareByNumericOrder);
      const existing = (await this.storage.getMeta(cacheKey)) as Aisle[] | null;
      const merged = (Array.isArray(existing)
        ? [...existing.filter((a) => a.storeId !== storeId), ...sortedRemote]
        : sortedRemote
      ).sort(compareByNumericOrder);
      await this.storage.setMeta(cacheKey, merged);
      return sortedRemote;
    } catch {
      const cached = (await this.storage.getMeta(cacheKey)) as Aisle[] | null;
      return Array.isArray(cached)
        ? cached.filter((a) => a.storeId === storeId).sort(compareByNumericOrder)
        : [];
    }
  }

  async createAisle(storeId: string, data: { name: string; sortOrder?: number }): Promise<Aisle> {
    const created = await firstValueFrom(
      this.http.post<Aisle>(`/api/catalogs/stores/${storeId}/aisles`, data, this.options),
    );
    const hhId = this.activeHouseholdId() || 'default';
    const cacheKey = `aisles_${hhId}`;
    const existing = (await this.storage.getMeta(cacheKey)) as Aisle[] | null;
    if (Array.isArray(existing)) {
      const merged = [...existing.filter((a) => a.id !== created.id), created].sort(compareByNumericOrder);
      await this.storage.setMeta(cacheKey, merged);
    }
    return created;
  }

  async updateAisle(id: string, data: { name?: string; sortOrder?: number }): Promise<Aisle> {
    const updated = await firstValueFrom(this.http.put<Aisle>(`/api/catalogs/aisles/${id}`, data, this.options));
    const hhId = this.activeHouseholdId() || 'default';
    const cacheKey = `aisles_${hhId}`;
    const existing = (await this.storage.getMeta(cacheKey)) as Aisle[] | null;
    if (Array.isArray(existing)) {
      const merged = existing.map((a) => (a.id === id ? updated : a)).sort(compareByNumericOrder);
      await this.storage.setMeta(cacheKey, merged);
    }
    return updated;
  }

  async deleteAisle(id: string): Promise<void> {
    await firstValueFrom(this.http.delete<void>(`/api/catalogs/aisles/${id}`, this.options));
    const hhId = this.activeHouseholdId() || 'default';
    const cacheKey = `aisles_${hhId}`;
    const existing = (await this.storage.getMeta(cacheKey)) as Aisle[] | null;
    if (Array.isArray(existing)) {
      await this.storage.setMeta(cacheKey, existing.filter((a) => a.id !== id));
    }
  }

  async reorderStoreAisles(storeId: string, aisleIds: string[]): Promise<Aisle[]> {
    const reordered = await firstValueFrom(
      this.http.post<Aisle[]>(`/api/catalogs/stores/${storeId}/aisles/reorder`, { aisleIds }, this.options),
    );
    const sorted = [...reordered].sort(compareByNumericOrder);
    const hhId = this.activeHouseholdId() || 'default';
    const cacheKey = `aisles_${hhId}`;
    const existing = (await this.storage.getMeta(cacheKey)) as Aisle[] | null;
    if (Array.isArray(existing)) {
      const merged = [...existing.filter((a) => a.storeId !== storeId), ...sorted].sort(compareByNumericOrder);
      await this.storage.setMeta(cacheKey, merged);
    }
    return sorted;
  }

  // Product Store
  getProductStores(productId: string): Promise<ProductStore[]> {
    return firstValueFrom(this.http.get<ProductStore[]>(`/api/products/${productId}/stores`, this.options));
  }

  async setProductStore(productId: string, storeId: string, data: Partial<ProductStore>): Promise<ProductStore> {
    const res = await firstValueFrom(
      this.http.put<ProductStore>(`/api/products/${productId}/stores/${storeId}`, data, this.options),
    );
    const existing = await this.storage.getProduct(productId);
    if (existing) {
      const currentStores = Array.isArray(existing.stores) ? [...existing.stores] : [];
      const idx = currentStores.findIndex((s) => s.storeId === storeId);
      if (idx >= 0) {
        currentStores[idx] = { ...currentStores[idx], ...res };
      } else {
        currentStores.push(res);
      }
      existing.stores = currentStores;
      await this.storage.putProduct(existing);
    }
    const hhId = this.activeHouseholdId();
    if (hhId) {
      this.productsDetailFetchedForHouseholds.delete(hhId);
    }
    return res;
  }

  async removeProductStore(productId: string, storeId: string): Promise<void> {
    await firstValueFrom(
      this.http.delete<void>(`/api/products/${productId}/stores/${storeId}`, this.options),
    );
    const existing = await this.storage.getProduct(productId);
    if (existing && Array.isArray(existing.stores)) {
      existing.stores = existing.stores.filter((s) => s.storeId !== storeId);
      await this.storage.putProduct(existing);
    }
    const hhId = this.activeHouseholdId();
    if (hhId) {
      this.productsDetailFetchedForHouseholds.delete(hhId);
    }
  }

  // Pictures
  async uploadProductPicture(productId: string, file: File, rotation = 0): Promise<{ fileName: string; url: string }> {
    const formData = new FormData();
    formData.append('file', file);
    if (rotation && rotation % 360 !== 0) {
      formData.append('rotation', String(rotation));
    }
    const res = await firstValueFrom(
      this.http.post<{ fileName: string; url: string }>(
        `/api/products/${productId}/picture`,
        formData,
        this.options,
      ),
    );
    const existing = await this.storage.getProduct(productId);
    if (existing) {
      const currentPics = Array.isArray(existing.pictureFileNames) ? existing.pictureFileNames : [];
      if (!currentPics.includes(res.fileName)) {
        existing.pictureFileNames = [...currentPics, res.fileName];
        await this.storage.putProduct(existing);
      }
      await this.invalidateDashboardCache(existing.householdId);
    }
    return res;
  }

  async rotateProductPicture(productId: string, fileName: string, degrees: number): Promise<void> {
    const normalized = ((Math.round(degrees) % 360) + 360) % 360;
    if (normalized === 0) return;

    await this.storage.enqueue({
      entity: 'picture_rotation',
      action: 'update',
      payload: { productId, fileName, degrees: normalized },
    });

    const existing = await this.storage.getProduct(productId);
    await this.invalidateDashboardCache(existing?.householdId || this.activeHouseholdId() || undefined);

    this.syncService.sync().catch(() => {});
  }

  async deleteProductPicture(productId: string, fileName: string): Promise<{ pictures: string[] }> {
    const res = await firstValueFrom(
      this.http.delete<{ pictures: string[] }>(`/api/products/${productId}/picture/${fileName}`, this.options),
    );
    const existing = await this.storage.getProduct(productId);
    if (existing) {
      existing.pictureFileNames = res.pictures;
      await this.storage.putProduct(existing);
      await this.invalidateDashboardCache(existing.householdId);
    }
    return res;
  }

  async reorderProductPictures(productId: string, pictureFileNames: string[]): Promise<{ pictures: string[] }> {
    const res = await firstValueFrom(
      this.http.put<{ pictures: string[] }>(`/api/products/${productId}/pictures/order`, { pictureFileNames }, this.options),
    );
    const existing = await this.storage.getProduct(productId);
    if (existing) {
      existing.pictureFileNames = res.pictures;
      await this.storage.putProduct(existing);
      await this.invalidateDashboardCache(existing.householdId);
    }
    return res;
  }

  // Product Ratings
  async getProductRatings(productId: string): Promise<ProductRatingsResponseDto> {
    const hhId = this.activeHouseholdId();
    const currentUserId = this.authService.currentUser()?.id ?? '';

    const buildOfflineFallback = async (): Promise<ProductRatingsResponseDto> => {
      if (!hhId) {
        return { productId, memberCount: 1, myRating: null, otherMembersRatings: [] };
      }
      const [cachedRatings, cachedMembers] = await Promise.all([
        this.storage.getProductRatings(hhId, productId),
        this.storage.getMeta(`household_members_${hhId}`),
      ]);
      const ratingByUser = new Map(cachedRatings.map((r) => [r.userId, r]));
      const myRecord = currentUserId ? ratingByUser.get(currentUserId) : undefined;
      const members: HouseholdMemberDto[] = Array.isArray(cachedMembers) ? cachedMembers : [];
      const otherMembersRatings: ProductMemberRatingDto[] = members
        .filter((m) => m.userId !== currentUserId)
        .map((m) => {
          const r = ratingByUser.get(m.userId);
          return {
            userId: m.userId,
            displayName: m.displayName,
            pictureUrl: m.pictureUrl,
            rating: r?.rating ?? null,
            updatedAt: r?.updatedAt ?? null,
          };
        })
        .sort((a, b) => a.displayName.localeCompare(b.displayName, undefined, { sensitivity: 'base' }));

      return {
        productId,
        memberCount: Math.max(members.length, 1),
        myRating: myRecord?.rating ?? null,
        otherMembersRatings,
      };
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return buildOfflineFallback();
    }

    try {
      const res = await firstValueFrom(
        this.http.get<ProductRatingsResponseDto>(`/api/products/${productId}/ratings`, this.options),
      );
      if (hhId) {
        const toCache: ProductRatingSyncDto[] = [];
        if (currentUserId) {
          toCache.push({
            id: `${productId}:${currentUserId}`,
            householdId: hhId,
            productId,
            userId: currentUserId,
            rating: res.myRating,
          });
        }
        for (const m of res.otherMembersRatings) {
          toCache.push({
            id: `${productId}:${m.userId}`,
            householdId: hhId,
            productId,
            userId: m.userId,
            rating: m.rating,
            updatedAt: m.updatedAt ?? undefined,
          });
        }
        await this.storage.saveProductRatings(toCache);
      }
      return res;
    } catch {
      return buildOfflineFallback();
    }
  }

  async setProductRating(
    productId: string,
    rating: number | null,
  ): Promise<{ productId: string; userId: string; rating: number | null; updatedAt: string }> {
    const hhId = this.activeHouseholdId() ?? '';
    const userId = this.authService.currentUser()?.id ?? '';
    const now = new Date().toISOString();
    const localRecord: ProductRatingSyncDto = {
      id: `${productId}:${userId}`,
      householdId: hhId,
      productId,
      userId,
      rating,
      updatedAt: now,
    };

    if (hhId && userId) {
      await this.storage.saveProductRating(localRecord);
    }

    await this.storage.enqueue({
      entity: 'product_rating',
      action: 'update',
      payload: localRecord,
    });
    await this.syncService.refreshPendingCount();
    this.syncService.sync().catch(() => {});

    return { productId, userId, rating, updatedAt: now };
  }

  // Products
  async getProducts(includeInactive = false): Promise<Product[]> {
    if (this.inFlightProductDeletePromises.size > 0) {
      await Promise.all([...this.inFlightProductDeletePromises]).catch(() => {});
    }
    const hhId = this.activeHouseholdId() || undefined;
    const isOnline = typeof navigator === 'undefined' || navigator.onLine;
    if (hhId) {
      const isHydrated = await this.syncService.isHouseholdHydrated(hhId);
      const local = (await this.storage.getProducts(hhId)).filter((p) => !this.pendingProductDeleteIds.has(p.id));
      if (isHydrated && local.length > 0) {
        this.syncService.sync().catch(() => {});
        if (
          isOnline &&
          !this.productsDetailFetchedForHouseholds.has(hhId) &&
          !local.some((p) => Array.isArray(p.stores))
        ) {
          void this.refreshProductDetails(hhId);
        }
        return this.enrichAndFilterProducts(local, hhId, includeInactive);
      }

      await this.syncService.sync().catch(() => {});
      const refreshed = (await this.storage.getProducts(hhId)).filter((p) => !this.pendingProductDeleteIds.has(p.id));
      const nowHydrated = await this.syncService.isHouseholdHydrated(hhId);
      if (nowHydrated || (!isOnline && refreshed.length > 0)) {
        if (
          isOnline &&
          !this.productsDetailFetchedForHouseholds.has(hhId) &&
          refreshed.length > 0 &&
          !refreshed.some((p) => Array.isArray(p.stores))
        ) {
          void this.refreshProductDetails(hhId);
        }
        return this.enrichAndFilterProducts(refreshed, hhId, includeInactive);
      }
    }

    try {
      const remote = await firstValueFrom(
        this.http.get<Product[]>('/api/products?includeInactive=true', this.options),
      );
      if (this.pendingProductDeleteIds.size === 0 && remote.length > 0) {
        await this.storage.saveProducts(remote);
        if (hhId) {
          this.productsDetailFetchedForHouseholds.add(hhId);
        }
      }
      const filteredRemote = remote.filter((p) => !this.pendingProductDeleteIds.has(p.id));
      return includeInactive ? filteredRemote : filteredRemote.filter((p) => p.active !== false);
    } catch {
      if (hhId) {
        const fallback = (await this.storage.getProducts(hhId)).filter((p) => !this.pendingProductDeleteIds.has(p.id));
        return this.enrichAndFilterProducts(fallback, hhId, includeInactive);
      }
      return [];
    }
  }

  private async refreshProductDetails(hhId: string): Promise<void> {
    const existing = this.productsDetailInFlight.get(hhId);
    if (existing) {
      return existing;
    }

    const task = (async () => {
      try {
        await this.syncService.sync().catch(() => {});
        const queue = await this.storage.getQueue();
        if (queue.some((q) => q.entity === 'product') || this.pendingProductDeleteIds.size > 0) {
          return;
        }
        const remote = await firstValueFrom(
          this.http.get<Product[]>('/api/products?includeInactive=true', this.options),
        );
        if (this.activeHouseholdId() !== hhId) {
          return;
        }
        // Re-check queue after the network roundtrip so an in-flight delete is never overwritten
        const postFetchQueue = await this.storage.getQueue();
        if (postFetchQueue.some((q) => q.entity === 'product') || this.pendingProductDeleteIds.size > 0) {
          return;
        }
        this.productsDetailFetchedForHouseholds.add(hhId);
        if (remote.length > 0) {
          await this.storage.saveProducts(remote);
          this.syncService.notifyDataRefreshed();
        }
      } catch {
        // Ignore background detail refresh errors when offline
      } finally {
        this.productsDetailInFlight.delete(hhId);
      }
    })();

    this.productsDetailInFlight.set(hhId, task);
    return task;
  }

  private async enrichAndFilterProducts(
    products: Product[],
    hhId: string,
    includeInactive: boolean,
  ): Promise<Product[]> {
    const stockItems = await this.storage.getStock(hhId);
    const stockByProduct = new Map<string, number>();
    for (const item of stockItems) {
      stockByProduct.set(item.productId, (stockByProduct.get(item.productId) ?? 0) + (item.amount || 0));
    }

    const productMap = new Map<string, Product>();
    const childrenMap = new Map<string, Product[]>();
    for (const p of products) {
      productMap.set(p.id, p);
      if (p.parentProductId) {
        const children = childrenMap.get(p.parentProductId) ?? [];
        children.push(p);
        childrenMap.set(p.parentProductId, children);
      }
    }

    const resolveAncestors = (productId: string): Array<{ id: string; name: string }> => {
      const ancestors: Array<{ id: string; name: string }> = [];
      let current = productMap.get(productId);
      const visited = new Set<string>();
      while (current?.parentProductId && !visited.has(current.parentProductId)) {
        visited.add(current.id);
        const parent = productMap.get(current.parentProductId);
        if (!parent) break;
        ancestors.unshift({ id: parent.id, name: parent.name });
        current = parent;
      }
      return ancestors;
    };

    const aggregatedMemo = new Map<string, number>();
    const calcAggregated = (productId: string, visiting = new Set<string>()): number => {
      if (aggregatedMemo.has(productId)) {
        return aggregatedMemo.get(productId)!;
      }
      if (visiting.has(productId)) {
        return 0;
      }
      visiting.add(productId);
      let total = stockByProduct.get(productId) ?? 0;
      for (const child of childrenMap.get(productId) ?? []) {
        total += calcAggregated(child.id, visiting);
      }
      visiting.delete(productId);
      aggregatedMemo.set(productId, total);
      return total;
    };

    return products
      .filter((p) => (includeInactive ? true : p.active !== false))
      .map((p) => {
        const ancestors = resolveAncestors(p.id);
        const hierarchyPath = [...ancestors.map((a) => a.name), p.name].join(' > ');
        const directStockAmount = stockByProduct.get(p.id) ?? 0;
        const aggregatedStockAmount = calcAggregated(p.id);
        return {
          ...p,
          ancestors,
          hierarchyPath,
          directStockAmount,
          aggregatedStockAmount,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async getProduct(id: string): Promise<Product> {
    const local = await this.storage.getProduct(id);
    if (local) return local;
    try {
      const remote = await firstValueFrom(this.http.get<Product>(`/api/products/${id}`, this.options));
      await this.storage.putProduct(remote);
      return remote;
    } catch {
      throw new Error(`Product not found: ${id}`);
    }
  }

  async createProduct(data: Partial<Product>): Promise<Product> {
    const id = data.id || `prod-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const hhId = this.activeHouseholdId() || data.householdId || '';
    const prod: Product = {
      id,
      householdId: hhId,
      name: data.name || 'New Product',
      description: data.description ?? null,
      productGroupId: data.productGroupId ?? null,
      active: data.active ?? true,
      defaultLocationId: data.defaultLocationId || (data as any).locationId || null,
      quStockId: data.quStockId ?? null,
      quPurchaseId: data.quPurchaseId ?? null,
      minStockAmount: data.minStockAmount ?? 0,
      defaultBestBeforeDays: data.defaultBestBeforeDays ?? 0,
      cannotBeFrozen: data.cannotBeFrozen ?? false,
      barcodes: data.barcodes || [],
      ...data,
    } as Product;
    await this.storage.putProduct(prod);
    await this.storage.enqueue({ entity: 'product', action: 'create', payload: prod });
    this.syncService.sync().catch(() => {});
    return prod;
  }

  async updateProduct(id: string, data: Partial<Product>): Promise<Product> {
    const existing = await this.storage.getProduct(id);
    const merged: Product = { ...(existing || {}), ...data, id } as Product;
    await this.storage.putProduct(merged);
    await this.storage.enqueue({ entity: 'product', action: 'update', payload: merged });
    await this.invalidateDashboardCache(merged.householdId);
    this.syncService.sync().catch(() => {});
    return merged;
  }

  async deleteProduct(id: string): Promise<void> {
    this.pendingProductDeleteIds.add(id);
    const localDeletePromise = (async () => {
      try {
        const existing = await this.storage.getProduct(id);
        await this.storage.deleteProduct(id);
        await this.storage.deleteProductRelatedData(id);
        await this.storage.enqueue({ entity: 'product', action: 'delete', payload: { id } });
        await this.invalidateDashboardCache(existing?.householdId || this.activeHouseholdId() || undefined);
      } finally {
        this.pendingProductDeleteIds.delete(id);
      }
    })();

    this.inFlightProductDeletePromises.add(localDeletePromise);
    try {
      await localDeletePromise;
    } finally {
      this.inFlightProductDeletePromises.delete(localDeletePromise);
    }
    this.syncService.sync().catch(() => {});
  }

  // Stock
  async getStock(dueSoonDays = 5): Promise<StockItem[]> {
    if (this.inFlightProductDeletePromises.size > 0) {
      await Promise.all([...this.inFlightProductDeletePromises]).catch(() => {});
    }
    const hhId = this.activeHouseholdId() || undefined;
    const isOnline = typeof navigator === 'undefined' || navigator.onLine;
    if (hhId) {
      const isHydrated = await this.syncService.isHouseholdHydrated(hhId);
      const local = await this.storage.getStock(hhId);
      if (isHydrated) {
        this.syncService.sync().catch(() => {});
        return this.enrichStockItems(local, hhId, dueSoonDays);
      }
      await this.syncService.sync().catch(() => {});
      const refreshed = await this.storage.getStock(hhId);
      const nowHydrated = await this.syncService.isHouseholdHydrated(hhId);
      if (nowHydrated || (!isOnline && refreshed.length > 0)) {
        return this.enrichStockItems(refreshed, hhId, dueSoonDays);
      }
    }
    try {
      const remote = await firstValueFrom(this.http.get<StockItem[]>('/api/stock', this.options));
      await this.storage.saveStock(remote);
      return remote;
    } catch {
      if (!hhId) return [];
      const fallback = await this.storage.getStock(hhId);
      return this.enrichStockItems(fallback, hhId, dueSoonDays);
    }
  }

  private async enrichStockItems(
    items: StockItem[],
    hhId: string,
    dueSoonDays = 5,
  ): Promise<StockItem[]> {
    const [products, catalogs] = await Promise.all([
      this.storage.getProducts(hhId),
      this.storage.getCatalogs(hhId),
    ]);
    const productMap = new Map(products.map((p) => [p.id, p]));
    const unitMap = new Map((catalogs?.units || []).map((u) => [u.id, u]));
    const locationMap = new Map((catalogs?.locations || []).map((l) => [l.id, l]));

    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const todayMs = new Date(`${todayStr}T00:00:00Z`).getTime();

    return items
      .map((item) => {
        const product = productMap.get(item.productId);
        const location = item.locationId ? locationMap.get(item.locationId) : null;
        const unit = product?.quStockId ? unitMap.get(product.quStockId) : null;
        const pictureFileNames = Array.isArray(product?.pictureFileNames) ? product.pictureFileNames : [];

        let effectiveBestBeforeDate = item.bestBeforeDate ?? null;
        if (effectiveBestBeforeDate && effectiveBestBeforeDate.startsWith('2999')) {
          effectiveBestBeforeDate = null;
        }

        let urgency: StockItem['urgency'] = 'none';
        let daysUntilExpiration: number | null = null;

        if (effectiveBestBeforeDate) {
          const itemMs = new Date(`${effectiveBestBeforeDate.slice(0, 10)}T00:00:00Z`).getTime();
          daysUntilExpiration = Math.ceil((itemMs - todayMs) / (24 * 60 * 60 * 1000));
          if (daysUntilExpiration < 0) {
            urgency = 'expired';
          } else if (daysUntilExpiration <= dueSoonDays) {
            urgency = 'due_soon';
          } else if (daysUntilExpiration <= dueSoonDays + 4) {
            urgency = 'approaching';
          } else {
            urgency = 'good';
          }
        }

        return {
          ...item,
          productName: product?.name || item.productName || 'Unknown Product',
          productPictureFileNames:
            pictureFileNames.length > 0 ? pictureFileNames : (item.productPictureFileNames ?? []),
          productPictureFileName: pictureFileNames[0] ?? item.productPictureFileName ?? null,
          productBarcodes: Array.isArray(product?.barcodes) ? product.barcodes : (item.productBarcodes ?? []),
          productCannotBeFrozen: product?.cannotBeFrozen ?? item.productCannotBeFrozen ?? false,
          productGroupId: product?.productGroupId ?? item.productGroupId ?? null,
          quName: unit?.name ?? item.quName ?? null,
          locationName: location?.name ?? item.locationName ?? null,
          bestBeforeDate: effectiveBestBeforeDate,
          urgency,
          daysUntilExpiration,
        };
      })
      .sort((a, b) => {
        if (a.bestBeforeDate && b.bestBeforeDate) {
          return a.bestBeforeDate.localeCompare(b.bestBeforeDate);
        }
        if (a.bestBeforeDate && !b.bestBeforeDate) return -1;
        if (!a.bestBeforeDate && b.bestBeforeDate) return 1;
        return a.productName.localeCompare(b.productName);
      });
  }

  async addStock(
    data: Partial<StockItem>,
    options?: { skipHistory?: boolean },
  ): Promise<StockItem & { historyId?: string }> {
    const id = data.id || `stock-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const hhId = this.activeHouseholdId() || data.householdId || '';
    const item: StockItem = {
      id,
      householdId: hhId,
      productId: data.productId || '',
      amount: data.amount ?? 1,
      locationId: data.locationId ?? null,
      bestBeforeDate: data.bestBeforeDate ?? null,
      purchasedDate: data.purchasedDate || new Date().toISOString().slice(0, 10),
      price: data.price ?? null,
      isOpen: Boolean(data.isOpen || (data as any).open),
      openedDate: data.openedDate ?? null,
      hideFromAlerts: Boolean(data.hideFromAlerts),
      note: data.note ?? null,
      productName: data.productName || 'Stock Item',
      locationName: data.locationName ?? null,
      productGroupId: data.productGroupId ?? null,
      productPictureFileName: data.productPictureFileName ?? null,
      quName: data.quName ?? null,
      urgency: data.urgency || 'none',
      daysUntilExpiration: data.daysUntilExpiration ?? null,
      createdAt: data.createdAt || new Date().toISOString(),
      updatedAt: data.updatedAt || new Date().toISOString(),
    };
    await this.storage.putStockItem(item);
    await this.storage.enqueue({ entity: 'stock', action: 'create', payload: item });

    let historyId: string | undefined;
    if (!options?.skipHistory && item.productId) {
      const ctx = await this.resolveHistoryContext(hhId, item.productId, null, item.locationId);
      historyId = await this.recordStockHistory({
        householdId: hhId,
        productId: item.productId,
        stockItemId: item.id,
        action: 'purchase',
        details: {
          amount: item.amount,
          unitName: item.quName || ctx.unitName,
          toLocationId: item.locationId,
          toLocationName: item.locationName || ctx.toLocationName,
          bestBeforeDate: item.bestBeforeDate,
          price: item.price,
          note: item.note,
        },
      });
    }

    await this.invalidateDashboardCache(item.householdId);
    this.syncService.sync().catch(() => {});
    return historyId ? { ...item, historyId } : item;
  }

  async adjustDate(id: string, data: { explicitDate?: string; days?: number }): Promise<StockItem> {
    const item = await this.storage.getStockItem(id);
    if (item) {
      if (data.explicitDate !== undefined) {
        item.bestBeforeDate = data.explicitDate || null;
      } else if (data.days !== undefined) {
        const base = item.bestBeforeDate ? new Date(item.bestBeforeDate) : new Date();
        base.setDate(base.getDate() + data.days);
        item.bestBeforeDate = base.toISOString().slice(0, 10);
      }
      await this.storage.putStockItem(item);
      await this.storage.enqueue({ entity: 'stock', action: 'update', payload: item });
      await this.invalidateDashboardCache(item.householdId);
      this.syncService.sync().catch(() => {});
      return item;
    }
    return { id, bestBeforeDate: data.explicitDate || null } as any;
  }

  async consumeStock(
    id: string,
    amount: number,
    options?: { isSpoiled?: boolean; locationId?: string; skipHistory?: boolean },
  ): Promise<{ consumed: boolean; remaining: number; historyId?: string }> {
    const existing = await this.storage.getStockItem(id);
    let historyId: string | undefined;
    if (existing && !options?.skipHistory) {
      const ctx = await this.resolveHistoryContext(existing.householdId, existing.productId, existing.locationId, null);
      historyId = await this.recordStockHistory({
        householdId: existing.householdId,
        productId: existing.productId,
        stockItemId: existing.id,
        action: 'consume',
        details: {
          amount: Math.min(amount, existing.amount),
          unitName: existing.quName || ctx.unitName,
          fromLocationId: existing.locationId,
          fromLocationName: existing.locationName || ctx.fromLocationName,
          isSpoiled: Boolean(options?.isSpoiled),
          bestBeforeDate: existing.bestBeforeDate,
        },
      });
    }

    if (!existing || amount >= existing.amount) {
      if (existing) {
        await this.storage.deleteStockItem(id);
      }
      await this.storage.enqueue({ entity: 'stock', action: 'delete', payload: { id } });
      await this.invalidateDashboardCache(existing?.householdId);
      this.syncService.sync().catch(() => {});
      return { consumed: true, remaining: 0, historyId };
    }
    existing.amount -= amount;
    if (options?.isSpoiled) {
      existing.note = existing.note ? `${existing.note} (Spoiled)` : 'Spoiled';
    }
    await this.storage.putStockItem(existing);
    await this.storage.enqueue({ entity: 'stock', action: 'update', payload: existing });
    await this.invalidateDashboardCache(existing.householdId);
    this.syncService.sync().catch(() => {});
    return { consumed: true, remaining: existing.amount, historyId };
  }

  async toggleOpen(id: string, options?: { skipHistory?: boolean }): Promise<StockItem> {
    const item = await this.storage.getStockItem(id);
    if (item) {
      const originalLocationId = item.locationId;
      item.isOpen = !item.isOpen;
      item.openedDate = item.isOpen ? new Date().toISOString().slice(0, 10) : null;
      if (item.isOpen) {
        const product = await this.storage.getProduct(item.productId);
        if (product?.moveOnOpen && product.openLocationId) {
          item.locationId = product.openLocationId;
        }
        if (product?.defaultBestBeforeDaysAfterOpen && product.defaultBestBeforeDaysAfterOpen > 0) {
          item.bestBeforeDate = this.capBestBeforeDate(item.bestBeforeDate, product.defaultBestBeforeDaysAfterOpen);
        }
      }
      await this.storage.putStockItem(item);
      await this.storage.enqueue({ entity: 'stock', action: 'update', payload: item });
      if (item.isOpen && !options?.skipHistory) {
        const ctx = await this.resolveHistoryContext(item.householdId, item.productId, originalLocationId, item.locationId);
        await this.recordStockHistory({
          householdId: item.householdId,
          productId: item.productId,
          stockItemId: item.id,
          action: 'open',
          details: {
            amount: item.amount,
            unitName: item.quName || ctx.unitName,
            fromLocationId: originalLocationId,
            fromLocationName: ctx.fromLocationName,
            toLocationId: item.locationId,
            toLocationName: ctx.toLocationName,
            bestBeforeDate: item.bestBeforeDate,
          },
        });
      }
      await this.invalidateDashboardCache(item.householdId);
      this.syncService.sync().catch(() => {});
      return item;
    }
    return { id, isOpen: true } as any;
  }

  async openStock(
    id: string,
    amount = 1,
    options?: { skipHistory?: boolean },
  ): Promise<{
    openedStockItem: StockItem;
    originalStockItem: StockItem | null;
    split: boolean;
    originalDate: string | null;
    originalLocationId: string | null;
    historyId?: string;
  }> {
    const item = await this.storage.getStockItem(id);
    if (!item) {
      const fallback: StockItem = {
        id,
        householdId: this.activeHouseholdId() || '',
        productId: '',
        productName: 'Stock Item',
        productPictureFileName: null,
        productGroupId: null,
        quName: null,
        bestBeforeDate: null,
        purchasedDate: null,
        price: null,
        locationId: null,
        locationName: null,
        openedDate: null,
        note: null,
        urgency: 'none',
        daysUntilExpiration: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        amount,
        isOpen: true,
      };
      return {
        openedStockItem: fallback,
        originalStockItem: null,
        split: false,
        originalDate: null,
        originalLocationId: null,
      };
    }

    const product = await this.storage.getProduct(item.productId);
    const originalDate = item.bestBeforeDate;
    const originalLocationId = item.locationId;
    const effectiveAmount = Math.max(1, amount);

    let openedLocationId = item.locationId;
    if (product?.moveOnOpen && product.openLocationId) {
      openedLocationId = product.openLocationId;
    }
    let openedBestBeforeDate = item.bestBeforeDate;
    if (product?.defaultBestBeforeDaysAfterOpen && product.defaultBestBeforeDaysAfterOpen > 0) {
      openedBestBeforeDate = this.capBestBeforeDate(item.bestBeforeDate, product.defaultBestBeforeDaysAfterOpen);
    }

    const todayStr = new Date().toISOString().slice(0, 10);

    if (item.amount <= effectiveAmount) {
      item.isOpen = true;
      item.openedDate = todayStr;
      if (openedLocationId) item.locationId = openedLocationId;
      item.bestBeforeDate = openedBestBeforeDate;
      await this.storage.putStockItem(item);
      await this.storage.enqueue({ entity: 'stock', action: 'update', payload: item });
      let historyId: string | undefined;
      if (!options?.skipHistory) {
        const ctx = await this.resolveHistoryContext(item.householdId, item.productId, originalLocationId, item.locationId);
        historyId = await this.recordStockHistory({
          householdId: item.householdId,
          productId: item.productId,
          stockItemId: item.id,
          action: 'open',
          details: {
            amount: item.amount,
            unitName: item.quName || ctx.unitName,
            fromLocationId: originalLocationId,
            fromLocationName: ctx.fromLocationName,
            toLocationId: item.locationId,
            toLocationName: ctx.toLocationName,
            bestBeforeDate: item.bestBeforeDate,
          },
        });
      }
      await this.invalidateDashboardCache(item.householdId);
      this.syncService.sync().catch(() => {});
      return {
        openedStockItem: item,
        originalStockItem: null,
        split: false,
        originalDate,
        originalLocationId,
        historyId,
      };
    }

    // Split batch
    item.amount -= effectiveAmount;
    await this.storage.putStockItem(item);
    await this.storage.enqueue({ entity: 'stock', action: 'update', payload: item });

    const newItem: StockItem = {
      ...item,
      id: `stock-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      amount: effectiveAmount,
      isOpen: true,
      openedDate: todayStr,
      locationId: openedLocationId || item.locationId,
      bestBeforeDate: openedBestBeforeDate || item.bestBeforeDate,
    };
    await this.storage.putStockItem(newItem);
    await this.storage.enqueue({ entity: 'stock', action: 'create', payload: newItem });
    let historyId: string | undefined;
    if (!options?.skipHistory) {
      const ctx = await this.resolveHistoryContext(
        newItem.householdId,
        newItem.productId,
        originalLocationId,
        newItem.locationId,
      );
      historyId = await this.recordStockHistory({
        householdId: newItem.householdId,
        productId: newItem.productId,
        stockItemId: newItem.id,
        action: 'open',
        details: {
          amount: effectiveAmount,
          unitName: newItem.quName || ctx.unitName,
          fromLocationId: originalLocationId,
          fromLocationName: ctx.fromLocationName,
          toLocationId: newItem.locationId,
          toLocationName: ctx.toLocationName,
          bestBeforeDate: newItem.bestBeforeDate,
        },
      });
    }
    await this.invalidateDashboardCache(item.householdId);
    this.syncService.sync().catch(() => {});
    return {
      openedStockItem: newItem,
      originalStockItem: item,
      split: true,
      originalDate,
      originalLocationId,
      historyId,
    };
  }

  async revertOpen(data: {
    openedStockItemId: string;
    originalStockItemId?: string | null;
    split: boolean;
    amount: number;
    originalDate: string | null;
    originalLocationId: string | null;
    historyId?: string | null;
  }): Promise<void> {
    if (data.historyId) {
      await this.deleteStockHistoryEntry(data.historyId);
    }
    if (data.split) {
      await this.storage.deleteStockItem(data.openedStockItemId);
      await this.storage.enqueue({ entity: 'stock', action: 'delete', payload: { id: data.openedStockItemId } });
      if (data.originalStockItemId) {
        const orig = await this.storage.getStockItem(data.originalStockItemId);
        if (orig) {
          orig.amount += data.amount;
          await this.storage.putStockItem(orig);
          await this.storage.enqueue({ entity: 'stock', action: 'update', payload: orig });
        }
      }
    } else {
      const orig = await this.storage.getStockItem(data.openedStockItemId);
      if (orig) {
        orig.isOpen = false;
        orig.openedDate = null;
        orig.bestBeforeDate = data.originalDate;
        orig.locationId = data.originalLocationId;
        await this.storage.putStockItem(orig);
        await this.storage.enqueue({ entity: 'stock', action: 'update', payload: orig });
      }
    }
    await this.invalidateDashboardCache();
    this.syncService.sync().catch(() => {});
  }

  async transferStock(data: {
    productId: string;
    stockItemId?: string;
    fromLocationId?: string;
    toLocationId: string;
    amount: number;
    skipHistory?: boolean;
  }): Promise<{ transferred: boolean; targetLocationId?: string; historyId?: string }> {
    const hhId = this.activeHouseholdId() || undefined;
    const allStock = await this.storage.getStock(hhId);
    const candidates = allStock.filter(
      (s) => s.productId === data.productId && (!data.fromLocationId || s.locationId === data.fromLocationId),
    );
    const target = (data.stockItemId ? allStock.find((s) => s.id === data.stockItemId) : null) || candidates[0];
    if (target) {
      const targetHouseholdId = target.householdId || hhId;
      const [product, catalogs] = await Promise.all([
        this.storage.getProduct(data.productId),
        targetHouseholdId ? this.storage.getCatalogs(targetHouseholdId) : Promise.resolve(null),
      ]);
      const locations = catalogs?.locations || [];
      const fromLoc = target.locationId ? locations.find((l) => l.id === target.locationId) : undefined;
      const toLoc = locations.find((l) => l.id === data.toLocationId);

      // Recalculate expiration date only when transitioning into or out of a freezer (not freezer -> freezer)
      let updatedBestBeforeDate = target.bestBeforeDate;
      if (
        !fromLoc?.isFreezer &&
        toLoc?.isFreezer &&
        product?.defaultBestBeforeDaysAfterFreezing &&
        product.defaultBestBeforeDaysAfterFreezing > 0
      ) {
        const d = new Date();
        d.setDate(d.getDate() + product.defaultBestBeforeDaysAfterFreezing);
        updatedBestBeforeDate = d.toISOString().slice(0, 10);
      } else if (
        fromLoc?.isFreezer &&
        !toLoc?.isFreezer &&
        product?.defaultBestBeforeDaysAfterThawing &&
        product.defaultBestBeforeDaysAfterThawing > 0
      ) {
        updatedBestBeforeDate = this.capBestBeforeDate(
          target.bestBeforeDate,
          product.defaultBestBeforeDaysAfterThawing,
        );
      }

      const movedAmount = Math.min(data.amount, target.amount);
      const originalLocationId = target.locationId;
      let movedStockItemId = target.id;
      if (target.amount <= data.amount) {
        target.locationId = data.toLocationId;
        target.bestBeforeDate = updatedBestBeforeDate;
        await this.storage.putStockItem(target);
        await this.storage.enqueue({ entity: 'stock', action: 'update', payload: target });
      } else {
        target.amount -= data.amount;
        await this.storage.putStockItem(target);
        await this.storage.enqueue({ entity: 'stock', action: 'update', payload: target });

        const moved: StockItem = {
          ...target,
          id: `stock-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          amount: data.amount,
          locationId: data.toLocationId,
          bestBeforeDate: updatedBestBeforeDate,
        };
        movedStockItemId = moved.id;
        await this.storage.putStockItem(moved);
        await this.storage.enqueue({ entity: 'stock', action: 'create', payload: moved });
      }

      let historyId: string | undefined;
      if (!data.skipHistory) {
        const unit = product?.quStockId
          ? (catalogs?.units || []).find((u) => u.id === product.quStockId)
          : undefined;
        historyId = await this.recordStockHistory({
          householdId: target.householdId || targetHouseholdId || '',
          productId: data.productId,
          stockItemId: movedStockItemId,
          action: 'move',
          details: {
            amount: movedAmount,
            unitName: target.quName || unit?.name || null,
            fromLocationId: originalLocationId,
            fromLocationName: fromLoc?.name ?? null,
            toLocationId: data.toLocationId,
            toLocationName: toLoc?.name ?? null,
            bestBeforeDate: updatedBestBeforeDate,
          },
        });
      }

      await this.invalidateDashboardCache(target.householdId);
      this.syncService.sync().catch(() => {});
      return { transferred: true, targetLocationId: data.toLocationId, historyId };
    }
    return { transferred: true };
  }

  async getProductHistory(productId: string): Promise<StockHistory[]> {
    const hhId = this.activeHouseholdId() || undefined;
    return this.storage.getStockHistory(hhId, productId);
  }

  async deleteStockHistoryEntry(id: string): Promise<void> {
    await this.storage.deleteStockHistory(id);
    await this.storage.enqueue({ entity: 'stock_history', action: 'delete', payload: { id } });
    this.syncService.sync().catch(() => {});
  }

  private async resolveHistoryContext(
    householdId: string,
    productId: string,
    fromLocationId: string | null,
    toLocationId: string | null,
  ): Promise<{ unitName: string | null; fromLocationName: string | null; toLocationName: string | null }> {
    const [product, catalogs] = await Promise.all([
      productId ? this.storage.getProduct(productId) : Promise.resolve(null),
      householdId ? this.storage.getCatalogs(householdId) : Promise.resolve(null),
    ]);
    const unitName = product?.quStockId
      ? (catalogs?.units || []).find((u) => u.id === product.quStockId)?.name ?? null
      : null;
    const locations = catalogs?.locations || [];
    const fromLocationName = fromLocationId ? locations.find((l) => l.id === fromLocationId)?.name ?? null : null;
    const toLocationName = toLocationId ? locations.find((l) => l.id === toLocationId)?.name ?? null : null;
    return { unitName, fromLocationName, toLocationName };
  }

  private async recordStockHistory(params: {
    householdId: string;
    productId: string;
    stockItemId: string | null;
    action: StockHistoryAction;
    details: StockHistoryDetails;
  }): Promise<string> {
    const id = `history-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const entry: StockHistory = {
      id,
      householdId: params.householdId,
      productId: params.productId,
      stockItemId: params.stockItemId,
      userId: this.authService.currentUser()?.id ?? null,
      action: params.action,
      details: params.details,
      occurredAt: new Date().toISOString(),
    };
    await this.storage.putStockHistory(entry);
    await this.storage.enqueue({ entity: 'stock_history', action: 'create', payload: entry });
    return id;
  }

  async updateStockItem(id: string, data: Partial<StockItem>): Promise<StockItem> {
    const item = await this.storage.getStockItem(id);
    const merged = { ...(item || {}), ...data, id } as StockItem;
    await this.storage.putStockItem(merged);
    await this.storage.enqueue({ entity: 'stock', action: 'update', payload: merged });
    await this.invalidateDashboardCache(merged.householdId);
    this.syncService.sync().catch(() => {});
    return merged;
  }

  async deleteStockItem(id: string): Promise<void> {
    const existing = await this.storage.getStockItem(id);
    await this.storage.deleteStockItem(id);
    await this.storage.enqueue({ entity: 'stock', action: 'delete', payload: { id } });
    await this.invalidateDashboardCache(existing?.householdId);
    this.syncService.sync().catch(() => {});
  }

  // Shopping Lists
  async getShoppingLists(): Promise<ShoppingList[]> {
    const hhId = this.activeHouseholdId() || undefined;
    const isOnline = typeof navigator === 'undefined' || navigator.onLine;
    if (hhId) {
      const isHydrated = await this.syncService.isHouseholdHydrated(hhId);
      const local = await this.storage.getShoppingLists(hhId);
      if (isHydrated && local.length > 0) {
        this.syncService.sync().catch(() => {});
        return local;
      }
      await this.syncService.sync().catch(() => {});
      const refreshed = await this.storage.getShoppingLists(hhId);
      const nowHydrated = await this.syncService.isHouseholdHydrated(hhId);
      if (nowHydrated || (!isOnline && refreshed.length > 0)) {
        return refreshed;
      }
    }
    try {
      const remote = await firstValueFrom(this.http.get<ShoppingList[]>('/api/shopping-list', this.options));
      await this.storage.saveShoppingLists(remote);
      return remote;
    } catch {
      return hhId ? this.storage.getShoppingLists(hhId) : [];
    }
  }

  async getDefaultShoppingList(): Promise<ShoppingList> {
    const lists = await this.getShoppingLists();
    return lists.find((l) => l.isDefault) || lists[0];
  }

  async createShoppingList(data: Partial<ShoppingList>): Promise<ShoppingList> {
    const id = data.id || `list-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const hhId = this.activeHouseholdId() || data.householdId || '';
    const list: ShoppingList = {
      id,
      householdId: hhId,
      name: data.name || 'Shopping List',
      storeId: data.storeId || null,
      isDefault: data.isDefault || false,
      sortOrder: data.sortOrder ?? 0,
    };
    await this.storage.putShoppingList(list);
    await this.storage.enqueue({ entity: 'shopping_list', action: 'create', payload: list });
    this.syncService.sync().catch(() => {});
    return list;
  }

  async updateShoppingList(id: string, data: Partial<ShoppingList>): Promise<ShoppingList> {
    const list = await this.storage.getShoppingList(id);
    const merged = { ...(list || {}), ...data, id } as ShoppingList;
    await this.storage.putShoppingList(merged);
    await this.storage.enqueue({ entity: 'shopping_list', action: 'update', payload: merged });
    this.syncService.sync().catch(() => {});
    return merged;
  }

  async deleteShoppingList(id: string): Promise<void> {
    await this.storage.deleteShoppingList(id);
    await this.storage.enqueue({ entity: 'shopping_list', action: 'delete', payload: { id } });
    this.syncService.sync().catch(() => {});
  }

  async reorderShoppingLists(listIds: string[]): Promise<void> {
    const updatedLists: ShoppingList[] = [];
    for (let i = 0; i < listIds.length; i++) {
      const list = await this.storage.getShoppingList(listIds[i]);
      if (list) {
        list.sortOrder = i;
        await this.storage.putShoppingList(list);
        updatedLists.push(list);
      }
    }
    await this.storage.enqueue({
      entity: 'shopping_list',
      action: 'update',
      payload: updatedLists.map((l) => ({ id: l.id, sortOrder: l.sortOrder })),
    });
    this.syncService.sync().catch(() => {});
  }

  // Shopping Items
  async getShoppingItems(listId?: string, storeId?: string): Promise<ShoppingListItem[]> {
    const hhId = this.activeHouseholdId() || undefined;
    const isOnline = typeof navigator === 'undefined' || navigator.onLine;
    if (hhId) {
      const isHydrated = await this.syncService.isHouseholdHydrated(hhId);
      const local = await this.storage.getShoppingItems(listId, hhId);
      if (isHydrated && local.length > 0) {
        this.syncService.sync().catch(() => {});
        if (isOnline && !this.productsDetailFetchedForHouseholds.has(hhId)) {
          const products = await this.storage.getProducts(hhId);
          if (products.length > 0 && !products.some((p) => Array.isArray(p.stores))) {
            void this.refreshProductDetails(hhId);
          }
        }
        return this.enrichShoppingItems(local, hhId, listId, storeId);
      }
      await this.syncService.sync().catch(() => {});
      const refreshed = await this.storage.getShoppingItems(listId, hhId);
      const nowHydrated = await this.syncService.isHouseholdHydrated(hhId);
      if (nowHydrated || (!isOnline && refreshed.length > 0)) {
        if (isOnline && !this.productsDetailFetchedForHouseholds.has(hhId)) {
          const products = await this.storage.getProducts(hhId);
          if (products.length > 0 && !products.some((p) => Array.isArray(p.stores))) {
            void this.refreshProductDetails(hhId);
          }
        }
        return this.enrichShoppingItems(refreshed, hhId, listId, storeId);
      }
    }
    try {
      const params = new URLSearchParams();
      if (listId) params.set('shoppingListId', listId);
      if (storeId) params.set('storeId', storeId);
      const qs = params.toString();
      const url = qs ? `/api/shopping-list/items?${qs}` : '/api/shopping-list/items';
      const remote = await firstValueFrom(this.http.get<ShoppingListItem[]>(url, this.options));
      await this.storage.saveShoppingItems(remote);
      return remote;
    } catch {
      if (!hhId) return [];
      const fallback = await this.storage.getShoppingItems(listId, hhId);
      return this.enrichShoppingItems(fallback, hhId, listId, storeId);
    }
  }

  private async enrichShoppingItems(
    items: ShoppingListItem[],
    hhId: string,
    listId?: string,
    storeId?: string,
  ): Promise<ShoppingListItem[]> {
    const [products, catalogs, stockItems, shoppingLists] = await Promise.all([
      this.storage.getProducts(hhId),
      this.storage.getCatalogs(hhId),
      this.storage.getStock(hhId),
      this.storage.getShoppingLists(hhId),
    ]);

    const productMap = new Map(products.map((p) => [p.id, p]));
    const unitMap = new Map((catalogs?.units || []).map((u) => [u.id, u]));
    const storeMap = new Map((catalogs?.stores || []).map((s) => [s.id, s]));

    const stockMap = new Map<string, number>();
    const earliestExpMap = new Map<string, string>();
    for (const s of stockItems) {
      stockMap.set(s.productId, (stockMap.get(s.productId) ?? 0) + (s.amount || 0));
      if (s.bestBeforeDate && s.bestBeforeDate !== '2999-12-31' && !s.bestBeforeDate.startsWith('2999')) {
        const cur = earliestExpMap.get(s.productId);
        if (!cur || s.bestBeforeDate.localeCompare(cur) < 0) {
          earliestExpMap.set(s.productId, s.bestBeforeDate);
        }
      }
    }

    const activeList = listId ? shoppingLists.find((l) => l.id === listId) : undefined;
    const associatedStoreId = activeList ? (activeList.storeId ?? null) : (storeId ?? null);

    return items
      .map((item) => {
        const product = item.productId ? productMap.get(item.productId) : null;
        const productStores = Array.isArray(product?.stores) ? product.stores : null;

        let aisle: string | null = null;
        let aisleOrder: number | null = null;
        let estimatedPrice: number | null = null;
        let storeIdToUse: string | null = null;

        if (associatedStoreId) {
          storeIdToUse = associatedStoreId;
          if (product && productStores) {
            const ps = productStores.find((s) => s.storeId === associatedStoreId);
            if (ps?.aisle) {
              aisle = ps.aisle;
              aisleOrder = ps.aisleOrder ?? null;
            }
            if (ps?.averagePrice) {
              estimatedPrice = ps.averagePrice * item.amount;
            }
          } else {
            aisle = item.aisle ?? null;
            aisleOrder = item.aisleOrder ?? null;
            estimatedPrice = item.estimatedPrice ?? null;
          }
        } else {
          aisle = null;
          aisleOrder = null;
          const preferredStore = product && productStores ? productStores.find((s) => s.isPreferred) : null;
          storeIdToUse = item.storeId || preferredStore?.storeId || null;
          if (product && storeIdToUse && productStores) {
            const ps = productStores.find((s) => s.storeId === storeIdToUse);
            if (ps?.averagePrice) {
              estimatedPrice = ps.averagePrice * item.amount;
            }
          } else if (!productStores) {
            estimatedPrice = item.estimatedPrice ?? null;
          }
        }

        const quId = item.quId || product?.quPurchaseId || product?.quStockId || null;
        const unit = quId ? unitMap.get(quId) : null;
        const picList = Array.isArray(product?.pictureFileNames) ? product.pictureFileNames : [];
        const productName = product?.name || item.customName || item.productName || 'Unnamed Item';

        return {
          ...item,
          productName,
          productPictureFileNames:
            picList.length > 0 ? picList : (item.productPictureFileNames ?? []),
          productPictureFileName: picList[0] ?? item.productPictureFileName ?? null,
          earliestExpirationDate: product
            ? (earliestExpMap.get(product.id) ?? item.earliestExpirationDate ?? null)
            : null,
          quId,
          quName: unit?.name ?? item.quName ?? null,
          storeId: storeIdToUse ?? null,
          storeName: storeIdToUse ? (storeMap.get(storeIdToUse)?.name ?? item.storeName ?? null) : null,
          aisle,
          aisleOrder,
          sortOrder: item.sortOrder ?? 0,
          estimatedPrice,
          currentStock: product ? (stockMap.get(product.id) ?? 0) : 0,
          minStockAmount: product?.minStockAmount ?? item.minStockAmount ?? 0,
        };
      })
      .sort((a, b) => {
        if (a.done !== b.done) {
          return a.done ? 1 : -1;
        }
        const aOrder =
          a.aisleOrder !== null && a.aisleOrder !== undefined ? Number(a.aisleOrder) : Number.MAX_SAFE_INTEGER;
        const bOrder =
          b.aisleOrder !== null && b.aisleOrder !== undefined ? Number(b.aisleOrder) : Number.MAX_SAFE_INTEGER;
        if (aOrder !== bOrder) {
          return aOrder - bOrder;
        }
        if (a.aisle && b.aisle && a.aisle !== b.aisle) {
          return a.aisle.localeCompare(b.aisle, undefined, { sensitivity: 'base' }) || a.aisle.localeCompare(b.aisle);
        }
        if (a.aisle && !b.aisle) return -1;
        if (!a.aisle && b.aisle) return 1;
        if ((a.sortOrder ?? 0) !== (b.sortOrder ?? 0)) {
          return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
        }
        return a.productName.localeCompare(b.productName);
      });
  }

  async addShoppingItem(data: Partial<ShoppingListItem>): Promise<ShoppingListItem> {
    const id = data.id || `shop-item-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const hhId = this.activeHouseholdId() || data.householdId || '';
    const item: ShoppingListItem = {
      id,
      householdId: hhId,
      shoppingListId: data.shoppingListId || '',
      productId: data.productId || null,
      productName: data.productName || data.customName || 'Custom Item',
      customName: data.customName ?? null,
      amount: data.amount ?? 1,
      note: data.note || null,
      done: data.done ?? false,
      storeId: data.storeId || null,
      aisle: data.aisle || null,
      aisleOrder: data.aisleOrder ?? null,
      sortOrder: data.sortOrder ?? 0,
      productPictureFileName: null,
      quId: null,
      quName: null,
      storeName: null,
      estimatedPrice: null,
      currentStock: 0,
      minStockAmount: 0,
      doneAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await this.storage.putShoppingItem(item);
    await this.storage.enqueue({ entity: 'shopping_item', action: 'create', payload: item });
    this.syncService.sync().catch(() => {});
    return item;
  }

  async updateShoppingItem(id: string, data: Partial<ShoppingListItem>): Promise<ShoppingListItem> {
    const item = await this.storage.getShoppingItem(id);
    const merged = { ...(item || {}), ...data, id } as ShoppingListItem;
    await this.storage.putShoppingItem(merged);
    await this.storage.enqueue({ entity: 'shopping_item', action: 'update', payload: merged });
    this.syncService.sync().catch(() => {});
    return merged;
  }

  async toggleShoppingItemDone(id: string): Promise<ShoppingListItem> {
    const item = await this.storage.getShoppingItem(id);
    if (item) {
      item.done = !item.done;
      item.doneAt = item.done ? new Date().toISOString() : null;
      await this.storage.putShoppingItem(item);
      await this.storage.enqueue({ entity: 'shopping_item', action: 'update', payload: item });
      this.syncService.sync().catch(() => {});
      return item;
    }
    return { id, done: true } as any;
  }

  async deleteShoppingItem(id: string): Promise<void> {
    await this.storage.deleteShoppingItem(id);
    await this.storage.enqueue({ entity: 'shopping_item', action: 'delete', payload: { id } });
    this.syncService.sync().catch(() => {});
  }

  async reorderShoppingItems(itemIds: string[]): Promise<void> {
    for (let i = 0; i < itemIds.length; i++) {
      const item = await this.storage.getShoppingItem(itemIds[i]);
      if (item) {
        item.sortOrder = i;
        await this.storage.putShoppingItem(item);
      }
    }
    await this.storage.enqueue({
      entity: 'shopping_item',
      action: 'reorder',
      payload: itemIds.map((id, sortOrder) => ({ id, sortOrder })),
    });
    this.syncService.sync().catch(() => {});
  }

  async clearDoneShoppingItems(listId?: string): Promise<{ deletedCount: number }> {
    const hhId = this.activeHouseholdId() || undefined;
    const items = await this.storage.getShoppingItems(listId, hhId);
    const doneItems = items.filter((i) => i.done);
    for (const item of doneItems) {
      await this.storage.deleteShoppingItem(item.id);
      await this.storage.enqueue({ entity: 'shopping_item', action: 'delete', payload: { id: item.id } });
    }
    this.syncService.sync().catch(() => {});
    return { deletedCount: doneItems.length };
  }

  async getMissingProducts(): Promise<MissingProduct[]> {
    try {
      return await firstValueFrom(this.http.get<MissingProduct[]>('/api/shopping-list/missing-products', this.options));
    } catch {
      return [];
    }
  }

  async addMissingProducts(shoppingListId?: string, productIds: string[] = []): Promise<{ addedCount: number }> {
    const targetListId = shoppingListId || (await this.getDefaultShoppingList())?.id || '';
    for (const pid of productIds) {
      await this.addShoppingItem({
        shoppingListId: targetListId,
        productId: pid,
        amount: 1,
      });
    }
    return { addedCount: productIds.length };
  }

  // Saved Filters
  getSavedFilters(): Promise<SavedFilter[]> {
    return firstValueFrom(this.http.get<SavedFilter[]>('/api/saved-filters', this.options));
  }

  saveFilter(name: string, filterConfig: any): Promise<SavedFilter> {
    return firstValueFrom(
      this.http.post<SavedFilter>('/api/saved-filters', { name, filterConfig: JSON.stringify(filterConfig) }, this.options),
    );
  }

  deleteSavedFilter(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`/api/saved-filters/${id}`, this.options));
  }

  // Sync Post
  rawSyncPost(payload: any): Promise<any> {
    return firstValueFrom(this.http.post<any>('/api/sync', payload, this.options));
  }

  sync(payload: any): Promise<any> {
    return this.rawSyncPost(payload);
  }

  syncNow(): Promise<boolean> {
    return this.syncService.sync();
  }

  // Profile & API Keys
  getProfile(): Promise<ProfileDataDto> {
    return firstValueFrom(this.http.get<ProfileDataDto>('/api/profile', this.options));
  }

  createApiKey(name: string): Promise<CreatedApiKeyDto> {
    return firstValueFrom(this.http.post<CreatedApiKeyDto>('/api/profile/api-keys', { name }, this.options));
  }

  revokeApiKey(keyId: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`/api/profile/api-keys/${keyId}`, this.options));
  }

  async updateProfileSettings(dto: {
    nextExpiringDays?: number;
    quickConsumeTimerSeconds?: number;
    mealieUrl?: string | null;
    mealieApiToken?: string | null;
    notificationEmail?: string | null;
    emailNotificationsEnabled?: boolean;
    notificationTime?: string;
    mealPlanEmailSettings?: Partial<Record<MealSlot, Partial<MealSlotEmailConfig>>>;
  }): Promise<UserSettingsDto> {
    const updated = await firstValueFrom(this.http.put<UserSettingsDto>('/api/profile/settings', dto, this.options));
    if (dto.nextExpiringDays !== undefined) {
      const hhId = this.activeHouseholdId() || 'default';
      await this.storage.setMeta(`next_expiring_days_${hhId}`, updated.nextExpiringDays);
      await this.invalidateDashboardCache(hhId);
    }
    return updated;
  }

  testNotification(): Promise<{ ok: boolean; message: string }> {
    return firstValueFrom(
      this.http.post<{ ok: boolean; message: string }>('/api/profile/notifications/test', {}, this.options),
    );
  }

  testMealSlotNotification(mealSlot: MealSlot): Promise<{ ok: boolean; message: string }> {
    return firstValueFrom(
      this.http.post<{ ok: boolean; message: string }>(
        '/api/profile/notifications/test-meal-slot',
        { mealSlot },
        this.options,
      ),
    );
  }

  testMealie(dto: { url: string; token: string }): Promise<MealieTestResultDto> {
    return firstValueFrom(
      this.http.post<MealieTestResultDto>(
        '/api/profile/mealie/test',
        {
          url: dto.url,
          token: dto.token,
          mealieUrl: dto.url,
          mealieApiToken: dto.token,
        },
        this.options,
      ),
    );
  }

  // Mealie Integration
  getMealieStatus(): Promise<{ configured: boolean; mealieUrl: string | null }> {
    return firstValueFrom(this.http.get<{ configured: boolean; mealieUrl: string | null }>('/api/mealie/status', this.options));
  }

  getMealieFoods(refresh = false): Promise<{ items: MealieFoodSummary[]; cachedAt: string; expiresAt: string }> {
    const url = `/api/mealie/foods${refresh ? '?refresh=true' : ''}`;
    return firstValueFrom(this.http.get<{ items: MealieFoodSummary[]; cachedAt: string; expiresAt: string }>(url, this.options));
  }

  getMealieRecipes(refresh = false): Promise<{ items: MealieRecipeSummary[]; cachedAt: string; expiresAt: string }> {
    const url = `/api/mealie/recipes${refresh ? '?refresh=true' : ''}`;
    return firstValueFrom(this.http.get<{ items: MealieRecipeSummary[]; cachedAt: string; expiresAt: string }>(url, this.options));
  }

  getProductMealieRecipes(productId: string, refresh = false): Promise<MealieProductRecipesResponse> {
    const url = `/api/mealie/products/${encodeURIComponent(productId)}/recipes${refresh ? '?refresh=true' : ''}`;
    return firstValueFrom(this.http.get<MealieProductRecipesResponse>(url, this.options));
  }

  private async invalidateDashboardCache(householdId?: string): Promise<void> {
    const hhId = householdId || this.activeHouseholdId() || 'default';
    await this.storage.invalidateDashboardData(hhId);
  }

  // Next Engine (Dashboard)
  async getNext(params?: { householdId?: string; days?: number }): Promise<NextResponseDto> {
    const hhId = params?.householdId || this.activeHouseholdId() || 'default';
    const cached = await this.storage.getDashboardData(hhId);
    if (cached) {
      const todayStr = new Date().toISOString().slice(0, 10);
      const cachedDateStr = cached.generatedAt ? cached.generatedAt.slice(0, 10) : '';
      const isStaleDay = cachedDateStr !== todayStr;
      const hasLegacyItemsWithoutPictureField = [...cached.expired, ...cached.expiringSoon].some(
        (item) => item.productPictureFileName === undefined,
      );
      if (!isStaleDay && !hasLegacyItemsWithoutPictureField) {
        this.syncService.sync().catch(() => {});
        return cached;
      }
    }

    const stock = await this.storage.getStock(hhId);
    const products = await this.storage.getProducts(hhId);
    if (stock.length > 0 || products.length > 0) {
      const catalogs = await this.storage.getCatalogs(hhId);
      const savedDays = await this.storage.getMeta(`next_expiring_days_${hhId}`);
      const configuredDays = params?.days || savedDays || 5;
      const computed = this.computeNextDataLocally(stock, products, configuredDays, catalogs);
      await this.storage.saveDashboardData(hhId, computed);
      this.syncService.sync().catch(() => {});
      return computed;
    }

    try {
      let url = '/api/next';
      const queryParts: string[] = [];
      if (params?.householdId) {
        queryParts.push(`householdId=${encodeURIComponent(params.householdId)}`);
      }
      if (params?.days) {
        queryParts.push(`days=${params.days}`);
      }
      if (queryParts.length > 0) {
        url += `?${queryParts.join('&')}`;
      }
      const remote = await firstValueFrom(this.http.get<NextResponseDto>(url, this.options));
      if (remote.summary?.configuredDays) {
        await this.storage.setMeta(`next_expiring_days_${hhId}`, remote.summary.configuredDays);
      }
      await this.storage.saveDashboardData(hhId, remote);
      return remote;
    } catch {
      return {
        summary: {
          expiredCount: 0,
          expiringSoonCount: 0,
          totalUniqueProductsInStock: 0,
          totalStockItems: 0,
          configuredDays: params?.days || 5,
        },
        expired: [],
        expiringSoon: [],
        household: { id: hhId, name: 'Home' },
        generatedAt: new Date().toISOString(),
      };
    }
  }

  computeNextDataLocally(
    stockItems: StockItem[],
    products: Product[],
    days = 5,
    catalogs?: { units?: QuantityUnit[]; locations?: Location[] },
  ): NextResponseDto {
    const productMap = new Map(products.map((p) => [p.id, p]));
    const unitMap = new Map((catalogs?.units || []).map((u) => [u.id, u]));
    const locationMap = new Map((catalogs?.locations || []).map((l) => [l.id, l]));

    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    const targetDate = new Date();
    targetDate.setDate(now.getDate() + days);
    const targetStr = targetDate.toISOString().slice(0, 10);

    const expired: any[] = [];
    const expiringSoon: any[] = [];
    const uniqueProductsInStockSet = new Set<string>();
    let totalStockItems = 0;

    for (const item of stockItems) {
      if (item.amount <= 0) continue;
      uniqueProductsInStockSet.add(item.productId);
      totalStockItems += item.amount;

      if (!item.bestBeforeDate || item.hideFromAlerts) continue;

      const prod = productMap.get(item.productId);
      const unit = prod?.quStockId ? unitMap.get(prod.quStockId) : null;
      const loc = item.locationId ? locationMap.get(item.locationId) : null;
      const pictureFileNames = Array.isArray(prod?.pictureFileNames) ? prod.pictureFileNames : [];

      const bbd = item.bestBeforeDate;
      const itemDate = new Date(`${bbd}T00:00:00Z`);
      const todayDate = new Date(`${todayStr}T00:00:00Z`);
      const diffMs = itemDate.getTime() - todayDate.getTime();
      const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));

      const payloadItem = {
        id: item.id,
        productId: item.productId,
        productName: prod?.name || item.productName || 'Unknown Product',
        productPictureFileName: pictureFileNames[0] ?? item.productPictureFileName ?? null,
        amount: item.amount,
        quantityUnit: unit?.name || 'units',
        location: loc?.name || item.locationName || 'Default Location',
        bestBeforeDate: bbd,
        isOpened: Boolean(item.isOpen),
      };

      if (bbd < todayStr) {
        expired.push({
          ...payloadItem,
          daysOverdue: Math.abs(diffDays),
        });
      } else if (bbd <= targetStr) {
        expiringSoon.push({
          ...payloadItem,
          daysRemaining: diffDays,
        });
      }
    }

    expired.sort((a, b) => b.daysOverdue - a.daysOverdue);
    expiringSoon.sort((a, b) => a.daysRemaining - b.daysRemaining);

    return {
      summary: {
        expiredCount: expired.length,
        expiringSoonCount: expiringSoon.length,
        totalUniqueProductsInStock: uniqueProductsInStockSet.size,
        totalStockItems: Math.round(totalStockItems * 100) / 100,
        configuredDays: days,
      },
      expired,
      expiringSoon,
      household: {
        id: this.activeHouseholdId() || 'hh',
        name: 'Home',
      },
      generatedAt: now.toISOString(),
    };
  }

  // Meal Planner (Offline-First)
  async getMealPlanEntries(): Promise<MealPlanEntry[]> {
    const hhId = this.activeHouseholdId() || undefined;
    const isOnline = typeof navigator === 'undefined' || navigator.onLine;
    if (hhId) {
      const isHydrated = await this.syncService.isHouseholdHydrated(hhId);
      const local = await this.storage.getMealPlanEntries(hhId);
      if (isHydrated) {
        this.syncService.sync().catch(() => {});
        return local;
      }
      await this.syncService.sync().catch(() => {});
      const refreshed = await this.storage.getMealPlanEntries(hhId);
      const nowHydrated = await this.syncService.isHouseholdHydrated(hhId);
      if (nowHydrated || (!isOnline && refreshed.length > 0)) {
        return refreshed;
      }
    }
    try {
      const remote = await firstValueFrom(this.http.get<MealPlanEntry[]>('/api/planner', this.options));
      await this.storage.saveMealPlanEntries(remote);
      return remote;
    } catch {
      return hhId ? this.storage.getMealPlanEntries(hhId) : [];
    }
  }

  async addMealPlanEntry(data: {
    id?: string;
    date: string;
    mealSlot: MealSlot;
    productId: string;
    sortOrder?: number;
    consumerUserIds?: string[] | null;
  }): Promise<MealPlanEntry> {
    const id =
      data.id ||
      (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `planner-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
    const hhId = this.activeHouseholdId() || '';
    const userId = this.authService.currentUser()?.id ?? null;
    const nowIso = new Date().toISOString();
    const entry: MealPlanEntry = {
      id,
      householdId: hhId,
      date: data.date,
      mealSlot: data.mealSlot,
      productId: data.productId,
      userId,
      consumerUserIds: data.consumerUserIds && data.consumerUserIds.length > 0 ? [...data.consumerUserIds] : null,
      sortOrder: data.sortOrder ?? 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await this.storage.putMealPlanEntry(entry);
    await this.storage.enqueue({ entity: 'meal_plan_entry', action: 'create', payload: entry });
    this.syncService.sync().catch(() => {});
    return entry;
  }

  async updateMealPlanEntry(
    id: string,
    data: Partial<Pick<MealPlanEntry, 'date' | 'mealSlot' | 'sortOrder' | 'consumerUserIds'>>,
  ): Promise<MealPlanEntry | null> {
    const hhId = this.activeHouseholdId() || undefined;
    const entries = await this.storage.getMealPlanEntries(hhId);
    const existing = entries.find((e) => e.id === id);
    if (!existing) return null;

    const normalizedConsumers =
      data.consumerUserIds === undefined
        ? existing.consumerUserIds ?? null
        : data.consumerUserIds && data.consumerUserIds.length > 0
          ? [...data.consumerUserIds]
          : null;

    const updated: MealPlanEntry = {
      ...existing,
      ...data,
      consumerUserIds: normalizedConsumers,
      updatedAt: new Date().toISOString(),
    };
    await this.storage.putMealPlanEntry(updated);
    await this.storage.enqueue({ entity: 'meal_plan_entry', action: 'update', payload: updated });
    this.syncService.sync().catch(() => {});
    return updated;
  }

  async deleteMealPlanEntry(id: string): Promise<void> {
    await this.storage.deleteMealPlanEntry(id);
    await this.storage.enqueue({ entity: 'meal_plan_entry', action: 'delete', payload: { id } });
    this.syncService.sync().catch(() => {});
  }

  // Meal Sets (Offline-First)
  async getMealSets(): Promise<MealSet[]> {
    const hhId = this.activeHouseholdId() || undefined;
    if (!hhId) return [];
    const isHydrated = await this.syncService.isHouseholdHydrated(hhId);
    if (isHydrated) {
      const local = await this.storage.getMealSets(hhId);
      this.syncService.sync().catch(() => {});
      return local;
    }
    await this.syncService.sync().catch(() => {});
    return this.storage.getMealSets(hhId);
  }

  async createMealSet(data: { name: string; productIds: string[] }): Promise<MealSet> {
    const hhId = this.activeHouseholdId() || '';
    const nowIso = new Date().toISOString();
    const mealSet: MealSet = {
      id: this.generateClientUuid('meal-set'),
      householdId: hhId,
      name: data.name.trim(),
      productIds: Array.from(new Set(data.productIds.filter((id) => Boolean(id)))),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await this.storage.putMealSet(mealSet);
    await this.storage.enqueue({ entity: 'meal_set', action: 'create', payload: mealSet });
    this.syncService.sync().catch(() => {});
    return mealSet;
  }

  async updateMealSet(id: string, data: Partial<Pick<MealSet, 'name' | 'productIds'>>): Promise<MealSet | null> {
    const hhId = this.activeHouseholdId() || undefined;
    const sets = await this.storage.getMealSets(hhId);
    const existing = sets.find((s) => s.id === id);
    if (!existing) return null;

    const updated: MealSet = {
      ...existing,
      ...(data.name !== undefined ? { name: data.name.trim() } : {}),
      ...(data.productIds !== undefined
        ? { productIds: Array.from(new Set(data.productIds.filter((pid) => Boolean(pid)))) }
        : {}),
      updatedAt: new Date().toISOString(),
    };
    await this.storage.putMealSet(updated);
    await this.storage.enqueue({ entity: 'meal_set', action: 'update', payload: updated });
    this.syncService.sync().catch(() => {});
    return updated;
  }

  async deleteMealSet(id: string): Promise<void> {
    await this.storage.deleteMealSet(id);
    await this.storage.enqueue({ entity: 'meal_set', action: 'delete', payload: { id } });
    this.syncService.sync().catch(() => {});
  }

  async addMealSetToSlot(
    mealSet: MealSet,
    date: string,
    mealSlot: MealSlot,
    consumerUserIds?: string[] | null,
  ): Promise<MealPlanEntry[]> {
    const hhId = this.activeHouseholdId() || '';
    const [existingEntries, products] = await Promise.all([
      this.storage.getMealPlanEntries(hhId || undefined),
      this.storage.getProducts(hhId || undefined),
    ]);
    const validProductIds = new Set(products.map((p) => p.id));
    const slotEntries = existingEntries.filter((e) => e.date === date && e.mealSlot === mealSlot);
    const alreadyInSlot = new Set(slotEntries.map((e) => e.productId));
    let nextSortOrder =
      slotEntries.length > 0 ? Math.max(...slotEntries.map((e) => e.sortOrder ?? 0)) + 1 : 0;

    const created: MealPlanEntry[] = [];
    for (const productId of mealSet.productIds) {
      if (!validProductIds.has(productId) || alreadyInSlot.has(productId)) {
        continue;
      }
      alreadyInSlot.add(productId);
      const entry = await this.addMealPlanEntry({
        date,
        mealSlot,
        productId,
        sortOrder: nextSortOrder++,
        ...(consumerUserIds && consumerUserIds.length > 0 ? { consumerUserIds } : {}),
      });
      created.push(entry);
    }
    return created;
  }

  // Household Food Types & Subjective Per-User Diet Plans (100% Offline-First via IndexedDB + Sync)
  private generateClientUuid(prefix: string): string {
    return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  async getFoodTypes(): Promise<FoodType[]> {
    const hhId = this.activeHouseholdId() || undefined;
    if (!hhId) return [];
    const isHydrated = await this.syncService.isHouseholdHydrated(hhId);
    if (isHydrated) {
      const cat = await this.storage.getCatalogs(hhId);
      this.syncService.sync().catch(() => {});
      return [...cat.foodTypes].sort(compareByNumericOrder);
    }
    await this.syncService.sync().catch(() => {});
    const refreshed = await this.storage.getCatalogs(hhId);
    return [...refreshed.foodTypes].sort(compareByNumericOrder);
  }

  async createFoodType(data: Partial<FoodType>): Promise<FoodType> {
    const hhId = this.activeHouseholdId() || '';
    const cat = await this.storage.getCatalogs(hhId);
    const trimmedName = (data.name || 'Food Type').trim();
    const normalizedKey = normalizeFoodTypeKey(data.key || trimmedName) || `type_${Date.now()}`;
    const existingByKey = cat.foodTypes.find((ft) => ft.key === normalizedKey);
    if (existingByKey) {
      return existingByKey;
    }
    const maxOrder = cat.foodTypes.reduce((max, ft) => Math.max(max, ft.sortOrder || 0), 0);
    const nowIso = new Date().toISOString();
    const created: FoodType = {
      id: data.id || this.generateClientUuid('ft'),
      householdId: hhId,
      key: normalizedKey,
      name: trimmedName,
      color: data.color || '#22c55e',
      sortOrder: data.sortOrder ?? maxOrder + 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await this.storage.saveCatalogs(hhId, { foodTypes: [...cat.foodTypes, created] }, { replace: true });
    await this.storage.enqueue({
      entity: 'catalog',
      action: 'create',
      payload: { ...created, catalogType: 'food_type' },
    });
    this.syncService.sync().catch(() => {});
    return created;
  }

  async updateFoodType(id: string, data: Partial<FoodType>): Promise<FoodType> {
    const hhId = this.activeHouseholdId() || '';
    const cat = await this.storage.getCatalogs(hhId);
    const existing = cat.foodTypes.find((ft) => ft.id === id);
    const nextName = data.name !== undefined ? data.name.trim() : existing?.name || 'Food Type';
    const requestedKey = data.key !== undefined ? normalizeFoodTypeKey(data.key) : existing?.key;
    const keyConflict = requestedKey
      ? cat.foodTypes.some((ft) => ft.id !== id && ft.key === requestedKey)
      : false;
    const merged: FoodType = {
      ...(existing || {
        id,
        householdId: hhId,
        key: normalizeFoodTypeKey(nextName) || `type_${id.slice(0, 8)}`,
        name: nextName,
        color: '#22c55e',
        sortOrder: 0,
      }),
      ...data,
      id,
      householdId: hhId,
      name: nextName,
      key: !keyConflict && requestedKey ? requestedKey : existing?.key || normalizeFoodTypeKey(nextName),
      updatedAt: new Date().toISOString(),
    };
    const updatedList = cat.foodTypes.some((ft) => ft.id === id)
      ? cat.foodTypes.map((ft) => (ft.id === id ? merged : ft))
      : [...cat.foodTypes, merged];
    await this.storage.saveCatalogs(hhId, { foodTypes: updatedList }, { replace: true });
    await this.storage.enqueue({
      entity: 'catalog',
      action: 'update',
      payload: { ...merged, catalogType: 'food_type' },
    });
    this.syncService.sync().catch(() => {});
    return merged;
  }

  async deleteFoodType(id: string): Promise<void> {
    const hhId = this.activeHouseholdId() || '';
    const cat = await this.storage.getCatalogs(hhId);
    await this.storage.saveCatalogs(
      hhId,
      { foodTypes: cat.foodTypes.filter((ft) => ft.id !== id) },
      { replace: true },
    );

    const products = await this.storage.getProducts(hhId);
    const affectedProducts = products.filter((p) => p.foodTypeId === id);
    if (affectedProducts.length > 0) {
      await this.storage.saveProducts(affectedProducts.map((prod) => ({ ...prod, foodTypeId: null })));
    }

    const rules = await this.storage.getDietPlanRules(hhId);
    for (const rule of rules.filter((r) => r.foodTypeId === id)) {
      await this.storage.deleteDietPlanRule(rule.id);
    }

    await this.storage.enqueue({
      entity: 'catalog',
      action: 'delete',
      payload: { id, catalogType: 'food_type' },
    });
    this.syncService.sync().catch(() => {});
  }

  async ensureStandardFoodTypes(): Promise<FoodType[]> {
    const hhId = this.activeHouseholdId() || '';
    if (!hhId) return [];
    const cat = await this.storage.getCatalogs(hhId);
    const byKey = new Map(cat.foodTypes.map((ft) => [ft.key, ft]));
    let maxOrder = cat.foodTypes.reduce((max, ft) => Math.max(max, ft.sortOrder || 0), 0);
    const nextList = [...cat.foodTypes];
    const nowIso = new Date().toISOString();

    for (const preset of STANDARD_FOOD_TYPES) {
      if (byKey.has(preset.key)) continue;
      maxOrder += 1;
      const created: FoodType = {
        id: this.generateClientUuid('ft'),
        householdId: hhId,
        key: preset.key,
        name: preset.name,
        color: preset.color,
        sortOrder: maxOrder,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      nextList.push(created);
      byKey.set(created.key, created);
      await this.storage.enqueue({
        entity: 'catalog',
        action: 'create',
        payload: { ...created, catalogType: 'food_type' },
      });
    }

    await this.storage.saveCatalogs(hhId, { foodTypes: nextList }, { replace: true });
    this.syncService.sync().catch(() => {});
    return [...nextList].sort(compareByNumericOrder);
  }

  async getDietPlans(): Promise<DietPlan[]> {
    const hhId = this.activeHouseholdId() || undefined;
    const userId = this.authService.currentUser()?.id || undefined;
    if (!hhId || !userId) return [];
    const isHydrated = await this.syncService.isHouseholdHydrated(hhId);
    if (isHydrated) {
      const local = await this.storage.getDietPlans(hhId, userId);
      this.syncService.sync().catch(() => {});
      return local;
    }
    await this.syncService.sync().catch(() => {});
    return this.storage.getDietPlans(hhId, userId);
  }

  async saveDietPlan(data: {
    id?: string;
    name: string;
    description?: string | null;
    templateKey?: string | null;
    sourceUrl?: string | null;
    isActive?: boolean;
  }): Promise<DietPlan> {
    const hhId = this.activeHouseholdId() || '';
    const userId = this.authService.currentUser()?.id || '';
    const existingList = await this.storage.getDietPlans(hhId, userId);
    const existing = data.id ? existingList.find((p) => p.id === data.id) : undefined;
    const nowIso = new Date().toISOString();

    const plan: DietPlan = {
      id: existing?.id || data.id || this.generateClientUuid('dp'),
      householdId: hhId,
      userId,
      name: data.name.trim(),
      description: data.description !== undefined ? data.description : existing?.description ?? null,
      templateKey: data.templateKey !== undefined ? data.templateKey : existing?.templateKey ?? null,
      sourceUrl: data.sourceUrl !== undefined ? data.sourceUrl : existing?.sourceUrl ?? null,
      isActive: data.isActive !== undefined ? Boolean(data.isActive) : existing?.isActive ?? false,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    if (plan.isActive) {
      for (const other of existingList) {
        if (other.id !== plan.id && other.isActive) {
          const deactivated: DietPlan = { ...other, isActive: false, updatedAt: nowIso };
          await this.storage.putDietPlan(deactivated);
          await this.storage.enqueue({ entity: 'diet_plan', action: 'update', payload: deactivated });
        }
      }
    }

    await this.storage.putDietPlan(plan);
    await this.storage.enqueue({
      entity: 'diet_plan',
      action: existing ? 'update' : 'create',
      payload: plan,
    });
    this.syncService.sync().catch(() => {});
    return plan;
  }

  async setActiveDietPlan(planId: string | null): Promise<DietPlan[]> {
    const hhId = this.activeHouseholdId() || '';
    const userId = this.authService.currentUser()?.id || '';
    if (!hhId || !userId) return [];
    const plans = await this.storage.getDietPlans(hhId, userId);
    const nowIso = new Date().toISOString();
    const updatedPlans: DietPlan[] = [];

    for (const p of plans) {
      const shouldBeActive = planId !== null && p.id === planId;
      if (p.isActive !== shouldBeActive) {
        const nextPlan: DietPlan = { ...p, isActive: shouldBeActive, updatedAt: nowIso };
        await this.storage.putDietPlan(nextPlan);
        await this.storage.enqueue({ entity: 'diet_plan', action: 'update', payload: nextPlan });
        updatedPlans.push(nextPlan);
      } else {
        updatedPlans.push(p);
      }
    }

    this.syncService.sync().catch(() => {});
    return updatedPlans;
  }

  async deleteDietPlan(id: string): Promise<void> {
    const hhId = this.activeHouseholdId() || '';
    const userId = this.authService.currentUser()?.id || '';
    const childRules = await this.storage.getDietPlanRules(hhId, userId, id);
    for (const rule of childRules) {
      await this.storage.deleteDietPlanRule(rule.id);
    }
    await this.storage.deleteDietPlan(id);
    await this.storage.enqueue({ entity: 'diet_plan', action: 'delete', payload: { id } });
    this.syncService.sync().catch(() => {});
  }

  async getDietPlanRules(dietPlanId?: string): Promise<DietPlanRule[]> {
    const hhId = this.activeHouseholdId() || undefined;
    const userId = this.authService.currentUser()?.id || undefined;
    if (!hhId || !userId) return [];
    const isHydrated = await this.syncService.isHouseholdHydrated(hhId);
    if (isHydrated) {
      const local = await this.storage.getDietPlanRules(hhId, userId, dietPlanId);
      this.syncService.sync().catch(() => {});
      return local;
    }
    await this.syncService.sync().catch(() => {});
    return this.storage.getDietPlanRules(hhId, userId, dietPlanId);
  }

  async saveDietPlanRule(data: {
    id?: string;
    dietPlanId: string;
    foodTypeId: string;
    period: DietRulePeriod;
    minCount: number | null;
    maxCount: number | null;
    notes?: string | null;
    sortOrder?: number;
  }): Promise<DietPlanRule> {
    const hhId = this.activeHouseholdId() || '';
    const userId = this.authService.currentUser()?.id || '';
    const existingRules = await this.storage.getDietPlanRules(hhId, userId, data.dietPlanId);
    const existing = data.id ? existingRules.find((r) => r.id === data.id) : undefined;
    const maxOrder = existingRules.reduce((max, r) => Math.max(max, r.sortOrder || 0), 0);
    const nowIso = new Date().toISOString();

    const rule: DietPlanRule = {
      id: existing?.id || data.id || this.generateClientUuid('dpr'),
      householdId: hhId,
      userId,
      dietPlanId: data.dietPlanId,
      foodTypeId: data.foodTypeId,
      period: data.period,
      minCount: data.minCount,
      maxCount: data.maxCount,
      notes: data.notes !== undefined ? data.notes?.trim() || null : existing?.notes ?? null,
      sortOrder: data.sortOrder ?? existing?.sortOrder ?? maxOrder + 1,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    await this.storage.putDietPlanRule(rule);
    await this.storage.enqueue({
      entity: 'diet_plan_rule',
      action: existing ? 'update' : 'create',
      payload: rule,
    });
    this.syncService.sync().catch(() => {});
    return rule;
  }

  async deleteDietPlanRule(id: string): Promise<void> {
    await this.storage.deleteDietPlanRule(id);
    await this.storage.enqueue({ entity: 'diet_plan_rule', action: 'delete', payload: { id } });
    this.syncService.sync().catch(() => {});
  }

  async importDietPlanJson(
    planJson: DietPlanJsonV1,
    activate = true,
  ): Promise<{ plan: DietPlan; rules: DietPlanRule[]; foodTypes: FoodType[] }> {
    const hhId = this.activeHouseholdId() || '';
    const userId = this.authService.currentUser()?.id || '';
    const cat = await this.storage.getCatalogs(hhId);
    const ftByKey = new Map(cat.foodTypes.map((ft) => [ft.key, ft]));
    let maxFtOrder = cat.foodTypes.reduce((max, ft) => Math.max(max, ft.sortOrder || 0), 0);
    const nextFoodTypes = [...cat.foodTypes];
    const nowIso = new Date().toISOString();

    for (const incomingFt of planJson.foodTypes) {
      const key = normalizeFoodTypeKey(incomingFt.key || incomingFt.name);
      if (!key || ftByKey.has(key)) continue;
      maxFtOrder += 1;
      const createdFt: FoodType = {
        id: this.generateClientUuid('ft'),
        householdId: hhId,
        key,
        name: incomingFt.name.trim(),
        color: incomingFt.color || '#22c55e',
        sortOrder: maxFtOrder,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      nextFoodTypes.push(createdFt);
      ftByKey.set(key, createdFt);
      await this.storage.enqueue({
        entity: 'catalog',
        action: 'create',
        payload: { ...createdFt, catalogType: 'food_type' },
      });
    }

    await this.storage.saveCatalogs(hhId, { foodTypes: nextFoodTypes }, { replace: true });

    const plan = await this.saveDietPlan({
      name: planJson.name,
      description: planJson.description ?? null,
      templateKey: planJson.templateKey ?? null,
      sourceUrl: planJson.sourceUrl ?? null,
      isActive: activate,
    });

    const createdRules: DietPlanRule[] = [];
    for (let i = 0; i < planJson.rules.length; i++) {
      const incomingRule = planJson.rules[i];
      const key = normalizeFoodTypeKey(incomingRule.foodTypeKey);
      const targetFt = ftByKey.get(key);
      if (!targetFt) continue;

      const savedRule: DietPlanRule = {
        id: this.generateClientUuid('dpr'),
        householdId: hhId,
        userId,
        dietPlanId: plan.id,
        foodTypeId: targetFt.id,
        period: incomingRule.period,
        minCount: incomingRule.minCount ?? null,
        maxCount: incomingRule.maxCount ?? null,
        notes: incomingRule.notes?.trim() || null,
        sortOrder: i + 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await this.storage.putDietPlanRule(savedRule);
      await this.storage.enqueue({
        entity: 'diet_plan_rule',
        action: 'create',
        payload: savedRule,
      });
      createdRules.push(savedRule);
    }

    this.syncService.sync().catch(() => {});
    return {
      plan,
      rules: createdRules,
      foodTypes: [...nextFoodTypes].sort(compareByNumericOrder),
    };
  }

  // System Admin (strictly online-only direct API calls; never IndexedDB / PWA sync)
  getAdminUsers(): Promise<AdminUserDto[]> {
    return firstValueFrom(
      this.http.get<AdminUserDto[]>('/api/admin/users', { withCredentials: true }),
    );
  }

  setAdminUserStatus(userId: string, isAdmin: boolean): Promise<AdminUserDto> {
    return firstValueFrom(
      this.http.patch<AdminUserDto>(
        `/api/admin/users/${encodeURIComponent(userId)}/admin`,
        { isAdmin },
        { withCredentials: true },
      ),
    );
  }

  getAdminBackups(): Promise<AdminBackupFileDto[]> {
    return firstValueFrom(
      this.http.get<AdminBackupFileDto[]>('/api/admin/backups', { withCredentials: true }),
    );
  }

  createAdminBackup(): Promise<AdminBackupResultDto> {
    return firstValueFrom(
      this.http.post<AdminBackupResultDto>('/api/admin/backups', {}, { withCredentials: true }),
    );
  }

  getAdminBackupDownloadUrl(fileName: string): string {
    return `/api/admin/backups/${encodeURIComponent(fileName)}/download`;
  }

  deleteAdminBackup(fileName: string): Promise<{ deleted: boolean; fileName: string }> {
    return firstValueFrom(
      this.http.delete<{ deleted: boolean; fileName: string }>(
        `/api/admin/backups/${encodeURIComponent(fileName)}`,
        { withCredentials: true },
      ),
    );
  }

  getAdminPrompts(command: string): Promise<CliPromptDefinition[]> {
    return firstValueFrom(
      this.http.get<CliPromptDefinition[]>(
        `/api/admin/prompts/${encodeURIComponent(command)}`,
        { withCredentials: true },
      ),
    );
  }

  restoreAdminFromBackup(fileName: string, safetyBackup: boolean): Promise<AdminRestoreResultDto> {
    return firstValueFrom(
      this.http.post<AdminRestoreResultDto>(
        '/api/admin/restore/from-backup',
        { fileName, safetyBackup },
        { withCredentials: true },
      ),
    );
  }

  private capBestBeforeDate(currentDate: string | null | undefined, daysToAdd: number): string {
    const target = new Date();
    target.setDate(target.getDate() + daysToAdd);
    const calculated = target.toISOString().slice(0, 10);
    if (!currentDate) {
      return calculated;
    }
    return calculated < currentDate ? calculated : currentDate;
  }

  restoreAdminFromUpload(file: File, safetyBackup: boolean): Promise<AdminRestoreResultDto> {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('safetyBackup', String(safetyBackup));
    return firstValueFrom(
      this.http.post<AdminRestoreResultDto>('/api/admin/restore/upload', formData, {
        withCredentials: true,
      }),
    );
  }
}
