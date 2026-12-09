import { Dialog } from '@angular/cdk/dialog';
import { CommonModule } from '@angular/common';
import { Component, computed, effect, inject, OnDestroy, OnInit, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import {
  LucideChartBar,
  LucideInfo,
  LucideNetwork,
  LucidePackage,
  LucidePlus,
  LucideSnowflake,
  LucideTrash
} from '@lucide/angular';
import { firstValueFrom, Subscription } from 'rxjs';
import { ApiService } from '../../core/api.service.js';
import { AuthService } from '../../core/auth.service.js';
import {
  Location,
  Product,
  ProductGroup,
  QuantityUnit,
  Store,
} from '../../core/models.js';
import { compareByName } from '../../core/sorting.utils.js';
import { normalizeForSearch } from '../../core/text.utils.js';
import { SyncService } from '../../core/sync.service.js';
import { UndoService } from '../../core/undo.service.js';
import { ConfirmModalComponent } from '../../shared/components/confirm-modal/confirm-modal.component.js';
import { ProductEditorModalComponent } from './product-editor-modal/product-editor-modal.component.js';
import { ProductInfoModalComponent } from './product-info-modal/product-info-modal.component.js';
import { ProductRelationsModalComponent } from './product-relations-modal/product-relations-modal.component.js';
import { ProductStockModalComponent } from './product-stock-modal/product-stock-modal.component.js';

@Component({
  selector: 'app-products',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    LucideChartBar,
    LucideInfo,
    LucideNetwork,
    LucidePackage,
    LucidePlus,
    LucideSnowflake,
    LucideTrash,
  ],
  templateUrl: './products.component.html',
  styleUrl: './products.component.scss',
})
export class ProductsComponent implements OnInit, OnDestroy {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly syncService = inject(SyncService, { optional: true });
  private readonly undoService = inject(UndoService);
  private readonly dialog = inject(Dialog);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly products = signal<Product[]>([]);
  readonly filteredProducts = signal<Product[]>([]);
  readonly productGroups = signal<ProductGroup[]>([]);
  readonly locations = signal<Location[]>([]);
  readonly units = signal<QuantityUnit[]>([]);
  readonly stores = signal<Store[]>([]);
  readonly isLoading = signal<boolean>(true);

  // Filters state
  readonly searchQuery = signal<string>('');
  filterGroupId = '';
  filterLocationId = '';
  filterStoreId = '';
  filterAisle = '';
  filterStatus = 'all';

  // Pagination state
  readonly currentPage = signal<number>(1);
  readonly pageSize = 24;

  readonly totalItems = computed(() => this.filteredProducts().length);
  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.totalItems() / this.pageSize)));
  readonly Math = Math;
  readonly paginatedProducts = computed(() => {
    const start = (this.currentPage() - 1) * this.pageSize;
    return this.filteredProducts().slice(start, start + this.pageSize);
  });

  private subs = new Subscription();
  private lastLoadedHouseholdId: string | null = null;
  private lastSyncCount = 0;
  private pendingDeleteIds = new Set<string>();
  private pendingDeleteUndoId: string | null = null;

  constructor() {
    effect(() => {
      const hhId = this.auth.activeHouseholdId();
      if (hhId && hhId !== this.lastLoadedHouseholdId) {
        this.lastLoadedHouseholdId = hhId;
        untracked(() => this.loadData());
      }
    });

    effect(() => {
      const syncCount = this.syncService?.onSyncCompleted() ?? 0;
      if (syncCount > 0 && syncCount !== this.lastSyncCount) {
        this.lastSyncCount = syncCount;
        if (untracked(() => this.auth.activeHouseholdId())) {
          untracked(() => this.refreshProductsFromLocal());
        }
      }
    });
  }

  ngOnInit() {
    this.subs.add(
      this.route.queryParams.subscribe((params) => {
        this.cancelSearchDebounce();
        this.searchQuery.set(params['q'] || '');
        this.filterGroupId = params['group'] || '';
        this.filterLocationId = params['location'] || '';
        this.filterStoreId = params['store'] || '';
        this.filterAisle = params['aisle'] || '';
        this.filterStatus = params['status'] || 'all';
        const p = parseInt(params['page'], 10);
        this.currentPage.set(!isNaN(p) && p > 0 ? p : 1);

        if (this.products().length > 0) {
          this.applyFilter();
        }
      }),
    );

    const hhId = this.auth.activeHouseholdId();
    if (hhId && hhId !== this.lastLoadedHouseholdId) {
      this.lastLoadedHouseholdId = hhId;
      this.loadData();
    }
  }

  private async refreshProductsFromLocal(): Promise<void> {
    try {
      const prods = await this.api.getProducts(true);
      this.products.set(prods.filter((item) => !this.pendingDeleteIds.has(item.id)));
      this.applyFilter();
    } catch {
      // Ignore background refresh errors
    }
  }

  ngOnDestroy() {
    if (this.pendingDeleteUndoId && this.undoService.activeAction()?.id === this.pendingDeleteUndoId) {
      this.undoService.dismiss();
    }
    this.cancelSearchDebounce();
    this.subs.unsubscribe();
  }

  async loadData() {
    this.isLoading.set(true);
    try {
      const [prods, groups, locs, units, stores] = await Promise.all([
        this.api.getProducts(true),
        this.api.getGroups(),
        this.api.getLocations(),
        this.api.getUnits(),
        this.api.getStores(),
      ]);

      this.products.set(prods);
      this.productGroups.set([...groups].sort(compareByName));
      this.locations.set([...locs].sort(compareByName));
      this.units.set([...units].sort(compareByName));
      this.stores.set([...stores].sort(compareByName));

      this.applyFilter();
    } finally {
      this.isLoading.set(false);
    }
  }

  private searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  private debounceSyncQueryParams(delayMs = 1000): void {
    this.cancelSearchDebounce();
    this.searchDebounceTimer = setTimeout(() => {
      this.searchDebounceTimer = null;
      this.syncQueryParams();
    }, delayMs);
  }

  private cancelSearchDebounce(): void {
    if (this.searchDebounceTimer) {
      clearTimeout(this.searchDebounceTimer);
      this.searchDebounceTimer = null;
    }
  }

  onFilterChange() {
    this.cancelSearchDebounce();
    this.currentPage.set(1);
    this.syncQueryParams();
    this.applyFilter();
  }

  onSearchChange(val: string) {
    this.searchQuery.set(val);
    this.currentPage.set(1);
    this.applyFilter();
    this.debounceSyncQueryParams(1000);
  }

  clearSearch() {
    this.cancelSearchDebounce();
    this.searchQuery.set('');
    this.currentPage.set(1);
    this.syncQueryParams();
    this.applyFilter();
  }

  goToPage(p: number) {
    if (p < 1 || p > this.totalPages()) return;
    this.cancelSearchDebounce();
    this.currentPage.set(p);
    this.syncQueryParams();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  clearAisleFilter() {
    this.filterAisle = '';
    this.onFilterChange();
  }

  syncQueryParams() {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        q: this.searchQuery().trim() || null,
        group: this.filterGroupId || null,
        location: this.filterLocationId || null,
        store: this.filterStoreId || null,
        aisle: this.filterAisle || null,
        status: this.filterStatus !== 'all' ? this.filterStatus : null,
        page: this.currentPage() > 1 ? this.currentPage() : null,
      },
      queryParamsHandling: 'merge',
    });
  }

  applyFilter() {
    let list = [...this.products()];
    const q = normalizeForSearch(this.searchQuery().trim());

    // 1. Text Search (name, barcode, description, hierarchyPath)
    if (q) {
      list = list.filter(
        (p) =>
          normalizeForSearch(p.name).includes(q) ||
          p.barcodes?.some((bc) => normalizeForSearch(bc).includes(q)) ||
          normalizeForSearch(p.hierarchyPath).includes(q) ||
          normalizeForSearch(p.description).includes(q),
      );
    }

    // 2. Category Filter
    if (this.filterGroupId) {
      list = list.filter((p) => p.productGroupId === this.filterGroupId);
    }

    // 2b. Location Filter
    if (this.filterLocationId) {
      list = list.filter(
        (p) => p.defaultLocationId === this.filterLocationId || p.openLocationId === this.filterLocationId,
      );
    }

    // 2c. Store Filter
    if (this.filterStoreId) {
      list = list.filter(
        (p) => p.defaultStoreId === this.filterStoreId || Boolean(p.stores?.some((ps) => ps.storeId === this.filterStoreId)),
      );
    }

    // 2d. Aisle Filter
    if (this.filterAisle) {
      const targetAisle = this.filterAisle.toLowerCase();
      list = list.filter((p) =>
        Boolean(
          p.stores?.some(
            (ps) =>
              (!this.filterStoreId || ps.storeId === this.filterStoreId) &&
              (ps.aisle || '').toLowerCase() === targetAisle,
          ),
        ),
      );
    }

    // 3. Status Filter (Active / Inactive)
    if (this.filterStatus === 'active') {
      list = list.filter((p) => p.active !== false);
    } else if (this.filterStatus === 'inactive') {
      list = list.filter((p) => p.active === false);
    }

    this.filteredProducts.set(list);

    if (this.products().length > 0) {
      const totalP = Math.max(1, Math.ceil(list.length / this.pageSize));
      if (this.currentPage() > totalP) {
        this.currentPage.set(totalP);
      }
    }
  }

  getStoreName(storeId: string): string {
    return this.stores().find((s) => s.id === storeId)?.name ?? 'Store';
  }

  openAddProductModal() {
    const dialogRef = this.dialog.open(ProductEditorModalComponent, {
      disableClose: true,
      data: {
        product: null,
        allProducts: this.products(),
        productGroups: this.productGroups(),
        locations: this.locations(),
        units: this.units(),
        stores: this.stores(),
      },
    });

    firstValueFrom(dialogRef.closed).then((res: any) => {
      if (res) {
        if (typeof res === 'object' && res.product) {
          const { product, isNew } = res;
          const currentList = this.products();
          if (isNew) {
            this.products.set([product, ...currentList]);
          } else {
            this.products.set(currentList.map((item) => (item.id === product.id ? product : item)));
          }
          this.applyFilter();
        } else {
          this.loadData();
        }
      }
    });
  }

  openProductInfoModal(p: Product) {
    const dialogRef = this.dialog.open(ProductInfoModalComponent, {
      disableClose: true,
      data: {
        product: p,
        allProducts: this.products(),
        productGroups: this.productGroups(),
        locations: this.locations(),
        units: this.units(),
        stores: this.stores(),
      },
    });

    firstValueFrom(dialogRef.closed).then((res: any) => {
      if (res) {
        if (typeof res === 'object' && res.product) {
          const { product, isNew } = res;
          const currentList = this.products();
          if (isNew) {
            this.products.set([product, ...currentList]);
          } else {
            this.products.set(currentList.map((item) => (item.id === product.id ? product : item)));
          }
          this.applyFilter();
        } else {
          this.loadData();
        }
      }
    });
  }

  openProductStockModal(p: Product) {
    this.dialog.open(ProductStockModalComponent, {
      data: {
        product: p,
        units: this.units(),
        locations: this.locations(),
        allProducts: this.products(),
      },
    });
  }

  openProductRelationsModal(p: Product) {
    const dialogRef = this.dialog.open(ProductRelationsModalComponent, {
      data: {
        product: p,
        allProducts: this.products(),
        productGroups: this.productGroups(),
        locations: this.locations(),
        units: this.units(),
        stores: this.stores(),
      },
    });

    firstValueFrom(dialogRef.closed).then((res: any) => {
      if (res?.hasChanges) {
        if (res.products) {
          this.products.set(res.products);
          this.applyFilter();
        } else {
          this.loadData();
        }
      }
    });
  }

  async confirmDeleteProduct(p: Product) {
    const confirmRef = this.dialog.open(ConfirmModalComponent, {
      data: {
        title: 'Delete Product',
        message: `Are you sure you want to delete "${p.name}"?`,
        confirmLabel: 'Delete Product',
        confirmVariant: 'danger',
      },
    });

    const confirmed = await firstValueFrom(confirmRef.closed);
    if (!confirmed) return;

    const currentList = this.products();
    const originalIndex = currentList.findIndex((item) => item.id === p.id);
    const originalPage = this.currentPage();

    this.pendingDeleteIds.add(p.id);
    this.products.set(currentList.filter((item) => item.id !== p.id));
    this.applyFilter();

    this.pendingDeleteUndoId = this.undoService.register({
      description: `Deleted "${p.name}"`,
      onUndo: async () => {
        this.pendingDeleteUndoId = null;
        this.pendingDeleteIds.delete(p.id);
        const list = [...this.products()];
        if (!list.some((item) => item.id === p.id)) {
          const insertAt = originalIndex >= 0 && originalIndex <= list.length ? originalIndex : list.length;
          list.splice(insertAt, 0, p);
          this.products.set(list);
        }
        this.currentPage.set(originalPage);
        this.applyFilter();
      },
      onCommit: async () => {
        this.pendingDeleteUndoId = null;
        this.pendingDeleteIds.delete(p.id);
        try {
          await this.api.deleteProduct(p.id);
        } catch (err) {
          console.error('Failed to delete product:', err);
        }
      },
    });
  }
}
