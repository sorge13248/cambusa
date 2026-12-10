import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { ApiService } from './api.service.js';
import { MaintenanceService } from './maintenance.service.js';
import { OfflineStorageService } from './offline-storage.service.js';

export type SyncStatus = 'online-ok' | 'syncing' | 'offline' | 'error' | 'conflict' | 'maintenance';

@Injectable({ providedIn: 'root' })
export class SyncService {
  private readonly api = inject(ApiService);
  private readonly maintenance = inject(MaintenanceService);
  private readonly storage = inject(OfflineStorageService);
  private wasInMaintenance = false;

  readonly status = signal<SyncStatus>('online-ok');
  readonly lastSyncAt = signal<string | null>(null);
  readonly pendingCount = signal<number>(0);
  readonly lastError = signal<string | null>(null);
  readonly conflicts = signal<number>(0);
  readonly onSyncCompleted = signal<number>(0);

  private inFlightSync: { householdId: string; promise: Promise<boolean> } | null = null;

  readonly lastSyncTime = computed<Date | null>(() => {
    const iso = this.lastSyncAt();
    return iso ? new Date(iso) : null;
  });

  readonly isOnline = computed<boolean>(() => {
    return this.status() !== 'offline' && this.status() !== 'maintenance';
  });

  constructor() {
    effect(() => {
      const inMaintenance = this.maintenance.isMaintenance();
      const prev = this.wasInMaintenance;
      this.wasInMaintenance = inMaintenance;

      untracked(() => {
        if (inMaintenance) {
          this.status.set('maintenance');
          this.lastError.set(null);
        } else if (prev && !inMaintenance) {
          this.status.set('online-ok');
          void this.sync();
        }
      });
    });

    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        this.status.set('online-ok');
        this.sync();
      });
      window.addEventListener('offline', () => this.status.set('offline'));
    }
    // Initialize lastSyncAt from meta storage
    this.storage.getMeta('lastSyncAt').then((val) => {
      if (val) this.lastSyncAt.set(val);
    });
    this.refreshPendingCount();
  }

  getLastSyncKey(householdId: string): string {
    return `lastSyncAt_v2_${householdId}`;
  }

  async isHouseholdHydrated(householdId?: string): Promise<boolean> {
    if (!householdId) return false;
    const val = await this.storage.getMeta(this.getLastSyncKey(householdId));
    return Boolean(val);
  }

  notifyDataRefreshed(): void {
    this.onSyncCompleted.update((c) => c + 1);
  }

  async refreshPendingCount(): Promise<void> {
    const queue = await this.storage.getQueue();
    this.pendingCount.set(queue.length);
  }

  async sync(): Promise<boolean> {
    if (this.maintenance.isMaintenance()) {
      this.status.set('maintenance');
      return false;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.status.set('offline');
      return false;
    }

    const hhId = this.api.activeHouseholdId();
    if (!hhId) {
      return true;
    }

    if (this.inFlightSync) {
      if (this.inFlightSync.householdId === hhId) {
        return this.inFlightSync.promise;
      }
      await this.inFlightSync.promise.catch(() => {});
    }

    const promise = this.performSync(hhId).finally(() => {
      if (this.inFlightSync?.promise === promise) {
        this.inFlightSync = null;
      }
    });
    this.inFlightSync = { householdId: hhId, promise };
    return promise;
  }

  private async performSync(hhId: string): Promise<boolean> {
    const maxChainedSyncs = 5;
    for (let attempt = 0; attempt < maxChainedSyncs; attempt++) {
      const ok = await this.executeSingleSync(hhId);
      if (!ok) {
        return false;
      }
      if (this.maintenance.isMaintenance() || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        return true;
      }
      if (this.api.activeHouseholdId() !== hhId) {
        return true;
      }
      const remainingQueue = await this.storage.getQueue();
      if (remainingQueue.length === 0) {
        return true;
      }
    }
    return true;
  }

  private async executeSingleSync(hhId: string): Promise<boolean> {
    this.status.set('syncing');
    this.lastError.set(null);

    try {
      const queue = await this.storage.getQueue();
      const lastSyncKey = this.getLastSyncKey(hhId);
      const lastSync = await this.storage.getMeta(lastSyncKey);
      const syncEpochKey = `syncEpoch_${hhId}`;
      const localEpoch = await this.storage.getMeta(syncEpochKey);

      const deletions = queue
        .filter((q) => q.action === 'delete')
        .map((q) => ({
          entityType: q.entity === 'catalog' ? (q.payload?.catalogType || q.payload?.type) : q.entity,
          entityId: q.payload?.id || q.payload,
        }))
        .filter((d) => Boolean(d.entityType && d.entityId));

      const catalogQueue = queue.filter((q) => q.entity === 'catalog' && q.action !== 'delete');
      const stripCatalogType = (itemPayload: any) => {
        const { type: _type, catalogType: _catalogType, ...rest } = itemPayload || {};
        return rest;
      };
      const stripCatalogMeta = (itemPayload: any) => {
        const { catalogType: _catalogType, ...rest } = itemPayload || {};
        return rest;
      };
      const catalogsPayload = {
        units: catalogQueue.filter((q) => q.payload?.type === 'unit').map((q) => stripCatalogType(q.payload)),
        groups: catalogQueue.filter((q) => q.payload?.type === 'group').map((q) => stripCatalogType(q.payload)),
        locations: catalogQueue.filter((q) => q.payload?.type === 'location').map((q) => stripCatalogType(q.payload)),
        stores: catalogQueue.filter((q) => q.payload?.type === 'store').map((q) => stripCatalogType(q.payload)),
        customFields: catalogQueue
          .filter((q) => q.payload?.catalogType === 'custom_field')
          .map((q) => stripCatalogMeta(q.payload)),
        foodTypes: catalogQueue
          .filter((q) => q.payload?.catalogType === 'food_type')
          .map((q) => stripCatalogMeta(q.payload)),
      };
      const hasCatalogChanges =
        catalogsPayload.units.length > 0 ||
        catalogsPayload.groups.length > 0 ||
        catalogsPayload.locations.length > 0 ||
        catalogsPayload.stores.length > 0 ||
        catalogsPayload.customFields.length > 0 ||
        catalogsPayload.foodTypes.length > 0;

      const pictureRotations = queue
        .filter((q) => q.entity === 'picture_rotation' && q.action !== 'delete')
        .map((q) => q.payload);

      const payload = {
        lastSyncAt: lastSync,
        ...(localEpoch ? { syncEpoch: localEpoch } : {}),
        changes: {
          products: queue.filter((q) => q.entity === 'product' && q.action !== 'delete').map((q) => q.payload),
          productRatings: queue
            .filter((q) => q.entity === 'product_rating' && q.action !== 'delete')
            .map((q) => q.payload),
          stock: queue.filter((q) => q.entity === 'stock' && q.action !== 'delete').map((q) => q.payload),
          stockHistory: queue
            .filter((q) => q.entity === 'stock_history' && q.action !== 'delete')
            .map((q) => q.payload),
          shoppingListItems: queue
            .filter((q) => q.entity === 'shopping_item' && q.action !== 'delete')
            .map((q) => q.payload),
          shoppingLists: queue
            .filter((q) => q.entity === 'shopping_list' && q.action !== 'delete')
            .flatMap((q) => (Array.isArray(q.payload) ? q.payload : [q.payload])),
          mealPlanEntries: queue
            .filter((q) => q.entity === 'meal_plan_entry' && q.action !== 'delete')
            .map((q) => q.payload),
          mealSets: queue
            .filter((q) => q.entity === 'meal_set' && q.action !== 'delete')
            .map((q) => q.payload),
          dietPlans: queue
            .filter((q) => q.entity === 'diet_plan' && q.action !== 'delete')
            .map((q) => q.payload),
          dietPlanRules: queue
            .filter((q) => q.entity === 'diet_plan_rule' && q.action !== 'delete')
            .map((q) => q.payload),
          catalogs: hasCatalogChanges ? catalogsPayload : undefined,
          deletions: deletions.length > 0 ? deletions : undefined,
          pictureRotations: pictureRotations.length > 0 ? pictureRotations : undefined,
        },
      };

      const response = await this.api.sync(payload);
      const isFullReset =
        Boolean(response.fullReset) ||
        Boolean(localEpoch && response.syncEpoch && response.syncEpoch !== localEpoch);

      let hasChanges = !lastSync || queue.length > 0 || isFullReset;

      if (isFullReset) {
        await this.storage.clearQueue();
        await this.storage.clearAllStores();
        this.pendingCount.set(0);
      } else {
        // Drain only the items that were part of this sync batch
        for (const item of queue) {
          await this.storage.removeQueueItem(item.id);
        }
        await this.refreshPendingCount();
      }

      // Ingest server changes into local IndexedDB stores
      if (response.serverChanges) {
        const applied = await this.applyServerChanges(hhId, response.serverChanges, isFullReset || !lastSync);
        if (applied) {
          hasChanges = true;
        }
      }

      // Reconcile tombstones (deletions from other clients or server)
      if (!isFullReset && response.tombstones && response.tombstones.length > 0) {
        hasChanges = true;
        for (const t of response.tombstones) {
          const type = t.entityType;
          const id = t.entityId;
          if (type === 'stock' || type === 'stock_item') {
            await this.storage.deleteStockItem(id);
          } else if (type === 'product') {
            await this.storage.deleteProduct(id);
            await this.storage.deleteProductRelatedData(id);
          } else if (type === 'shopping_item') {
            await this.storage.deleteShoppingItem(id);
          } else if (type === 'shopping_list') {
            await this.storage.deleteShoppingList(id);
          } else if (type === 'meal_plan_entry') {
            await this.storage.deleteMealPlanEntry(id);
          } else if (type === 'meal_set') {
            await this.storage.deleteMealSet(id);
          } else if (type === 'diet_plan') {
            await this.storage.deleteDietPlan(id);
          } else if (type === 'diet_plan_rule') {
            await this.storage.deleteDietPlanRule(id);
          } else if (type === 'stock_history') {
            await this.storage.deleteStockHistory(id);
          } else if (
            type === 'unit' ||
            type === 'quantity_unit' ||
            type === 'group' ||
            type === 'product_group' ||
            type === 'location' ||
            type === 'store' ||
            type === 'product_custom_field' ||
            type === 'food_type'
          ) {
            await this.storage.removeCatalogItem(hhId, type, id);
          }
        }
      }

      const syncedAt = response.syncedAt || new Date().toISOString();
      await this.storage.setMeta(lastSyncKey, syncedAt);
      await this.storage.setMeta('lastSyncAt', syncedAt);
      if (response.syncEpoch) {
        await this.storage.setMeta(syncEpochKey, response.syncEpoch);
      }
      this.lastSyncAt.set(syncedAt);
      this.status.set('online-ok');
      if (hasChanges) {
        await this.storage.invalidateDashboardData(hhId);
        this.onSyncCompleted.update((c) => c + 1);
      }
      return true;
    } catch (err: any) {
      if (err?.status === 503 && err?.error?.code === 'MAINTENANCE_MODE') {
        this.status.set('maintenance');
        this.lastError.set(null);
        return false;
      }
      this.status.set('error');
      this.lastError.set(err?.message || 'Sync failed');
      return false;
    }
  }

  async downloadServerVersion(): Promise<boolean> {
    if (this.maintenance.isMaintenance()) {
      this.status.set('maintenance');
      return false;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.status.set('offline');
      return false;
    }

    const hhId = this.api.activeHouseholdId();
    if (!hhId) {
      return false;
    }

    if (this.inFlightSync) {
      await this.inFlightSync.promise.catch(() => {});
    }

    this.status.set('syncing');
    this.lastError.set(null);

    try {
      await this.storage.clearQueue();
      await this.storage.clearAllStores();
      this.pendingCount.set(0);

      const payload = {
        lastSyncAt: null,
        changes: {},
      };

      const response = await this.api.sync(payload);

      if (response.serverChanges) {
        await this.applyServerChanges(hhId, response.serverChanges, true);
      }

      const syncedAt = response.syncedAt || new Date().toISOString();
      await this.storage.setMeta(this.getLastSyncKey(hhId), syncedAt);
      await this.storage.setMeta('lastSyncAt', syncedAt);
      if (response.syncEpoch) {
        await this.storage.setMeta(`syncEpoch_${hhId}`, response.syncEpoch);
      }
      this.lastSyncAt.set(syncedAt);
      this.status.set('online-ok');
      this.onSyncCompleted.update((c) => c + 1);
      return true;
    } catch (err: any) {
      if (err?.status === 503 && err?.error?.code === 'MAINTENANCE_MODE') {
        this.status.set('maintenance');
        this.lastError.set(null);
        return false;
      }
      this.status.set('error');
      this.lastError.set(err?.message || 'Download from server failed');
      return false;
    }
  }

  private async applyServerChanges(hhId: string, serverChanges: any, replaceCatalogs: boolean): Promise<boolean> {
    let hasChanges = false;
    if (serverChanges.products && serverChanges.products.length > 0) {
      await this.storage.saveProducts(serverChanges.products);
      hasChanges = true;
    }
    if (serverChanges.productRatings && serverChanges.productRatings.length > 0) {
      await this.storage.saveProductRatings(serverChanges.productRatings);
      hasChanges = true;
    }
    if (serverChanges.stock && serverChanges.stock.length > 0) {
      await this.storage.saveStock(serverChanges.stock);
      hasChanges = true;
    }
    if (serverChanges.stockHistory && serverChanges.stockHistory.length > 0) {
      await this.storage.saveStockHistory(serverChanges.stockHistory);
      hasChanges = true;
    }
    if (serverChanges.shoppingListItems && serverChanges.shoppingListItems.length > 0) {
      await this.storage.saveShoppingItems(serverChanges.shoppingListItems);
      hasChanges = true;
    }
    if (serverChanges.shoppingLists && serverChanges.shoppingLists.length > 0) {
      await this.storage.saveShoppingLists(serverChanges.shoppingLists);
      await this.storage.setMeta(`shopping_lists_${hhId}`, serverChanges.shoppingLists);
      hasChanges = true;
    }
    if (serverChanges.mealPlanEntries && serverChanges.mealPlanEntries.length > 0) {
      await this.storage.saveMealPlanEntries(serverChanges.mealPlanEntries);
      hasChanges = true;
    }
    if (serverChanges.mealSets && serverChanges.mealSets.length > 0) {
      await this.storage.saveMealSets(serverChanges.mealSets);
      hasChanges = true;
    }
    if (serverChanges.dietPlans && serverChanges.dietPlans.length > 0) {
      await this.storage.saveDietPlans(serverChanges.dietPlans);
      hasChanges = true;
    }
    if (serverChanges.dietPlanRules && serverChanges.dietPlanRules.length > 0) {
      await this.storage.saveDietPlanRules(serverChanges.dietPlanRules);
      hasChanges = true;
    }
    if (serverChanges.catalogs) {
      const cat = serverChanges.catalogs;
      if (
        (cat.units && cat.units.length > 0) ||
        (cat.groups && cat.groups.length > 0) ||
        (cat.locations && cat.locations.length > 0) ||
        (cat.stores && cat.stores.length > 0) ||
        (cat.customFields && cat.customFields.length > 0) ||
        (cat.foodTypes && cat.foodTypes.length > 0)
      ) {
        hasChanges = true;
      }
      await this.storage.saveCatalogs(hhId, cat, {
        replace: replaceCatalogs,
      });
    }
    return hasChanges;
  }
}
