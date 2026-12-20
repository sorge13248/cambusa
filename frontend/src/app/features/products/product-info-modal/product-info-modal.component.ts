import { CommonModule } from '@angular/common';
import { Component, computed, effect, inject, input, OnDestroy, OnInit, output, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { DIALOG_DATA, Dialog, DialogRef } from '@angular/cdk/dialog';
import { firstValueFrom, Subscription } from 'rxjs';
import {
  LucideArchive,
  LucideCheck,
  LucideChevronRight,
  LucideClock,
  LucideCopy,
  LucideFolderTree,
  LucideHistory,
  LucideLayers,
  LucideMapPin,
  LucideNetwork,
  LucidePackage,
  LucidePencil,
  LucideScale,
  LucideShare2,
  LucideShoppingCart,
  LucideSlidersHorizontal,
  LucideSnowflake,
  LucideStore,
  LucideX,
} from '@lucide/angular';
import {
  FoodType,
  Location,
  MealieLinkedFood,
  MealieLinkedRecipe,
  MealieRecipeSummary,
  Product,
  ProductCustomField,
  ProductMemberRatingDto,
  ProductStore,
} from '../../../core/models.js';
import {
  EffectiveProductFoodType,
  resolveEffectiveProductFoodTypeMap,
} from '../../../core/diet-plan-evaluator.js';
import { ApiService } from '../../../core/api.service.js';
import { SyncService } from '../../../core/sync.service.js';
import { compareByNumericOrder } from '../../../core/sorting.utils.js';
import { CollapsibleSectionComponent } from '../../../shared/components/collapsible-section/collapsible-section.component.js';
import { MealieRecipesCardComponent } from '../../../shared/components/mealie-recipes-card/mealie-recipes-card.component.js';
import { StarRatingComponent } from '../../../shared/components/star-rating/star-rating.component.js';
import {
  PhotoItem,
  ProductDetailViewComponent,
  ProductEditorModalData,
} from '../product-detail-view/product-detail-view.component.js';
import { ProductStockModalComponent } from '../product-stock-modal/product-stock-modal.component.js';
import { ProductEditorModalComponent } from '../product-editor-modal/product-editor-modal.component.js';
import { ShoppingAddModalComponent } from '../../shopping/shopping-add-modal/shopping-add-modal.component.js';
import {
  buildProductInfoActions,
  buildProductInfoShareUrl,
  ProductInfoActionDefinition,
  ProductInfoActionId,
} from './product-info-actions.js';

export type ProductInfoModalData = ProductEditorModalData;

export interface ConfiguredStoreInfo {
  storeId: string;
  storeName: string;
  aisle: string | null;
  aisleOrder: number | null;
  averagePrice: number | null;
}

@Component({
  selector: 'app-product-info-modal',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ProductDetailViewComponent,
    CollapsibleSectionComponent,
    MealieRecipesCardComponent,
    StarRatingComponent,
    LucideArchive,
    LucideCheck,
    LucideChevronRight,
    LucideClock,
    LucideCopy,
    LucideFolderTree,
    LucideHistory,
    LucideLayers,
    LucideMapPin,
    LucideNetwork,
    LucidePackage,
    LucidePencil,
    LucideScale,
    LucideShare2,
    LucideShoppingCart,
    LucideSlidersHorizontal,
    LucideSnowflake,
    LucideStore,
    LucideX,
  ],
  templateUrl: './product-info-modal.component.html',
  styleUrl: './product-info-modal.component.scss',
  host: {
    '[class.is-page]': 'isPage()',
  },
})
export class ProductInfoModalComponent implements OnInit, OnDestroy {
  private readonly rawData = inject<ProductInfoModalData | null>(DIALOG_DATA, { optional: true });
  private readonly dialogRef = inject(DialogRef, { optional: true });
  private readonly dialog = inject(Dialog);
  private readonly router = inject(Router);
  private readonly api = inject(ApiService);
  private readonly syncService = inject(SyncService, { optional: true });
  readonly detailView = viewChild(ProductDetailViewComponent);

  readonly data = input<ProductInfoModalData | null>(null);
  readonly isPage = input<boolean>(false);
  readonly saved = output<{ product: Product; isNew: boolean }>();
  readonly closed = output<void>();

  private lastSyncCounter = 0;
  private lastLoadedProductId: string | null = null;
  private shareResetTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.lastSyncCounter = this.syncService?.onSyncCompleted() ?? 0;

    effect(() => {
      const inputData = this.data();
      if (inputData) {
        const nextProductId = inputData.product?.id ?? null;
        this.modalData.set(inputData);
        if (nextProductId !== this.lastLoadedProductId) {
          this.mode.set('info');
          this.isDuplicating.set(false);
          this.loadInfoMetadata();
        }
      }
    });

    effect(() => {
      const syncCounter = this.syncService?.onSyncCompleted() ?? 0;
      if (syncCounter > this.lastSyncCounter) {
        this.lastSyncCounter = syncCounter;
        if (this.mode() === 'info') {
          const productId = this.modalData().product?.id;
          if (productId && typeof this.api.getProduct === 'function') {
            void this.api.getProduct(productId).then((fresh) => {
              this.modalData.update((current) => ({ ...current, product: fresh }));
            }).catch(() => {});
          }
        }
      }
    });
  }

  readonly mode = signal<'info' | 'edit'>('info');
  readonly isDuplicating = signal<boolean>(false);
  readonly shareState = signal<'idle' | 'copied' | 'error'>('idle');
  readonly modalData = signal<ProductInfoModalData>(
    this.rawData ?? {
      product: null,
      allProducts: [],
      productGroups: [],
      locations: [],
      units: [],
      stores: [],
    },
  );
  readonly topbarActions = computed<ProductInfoActionDefinition[]>(() =>
    buildProductInfoActions({
      hasProduct: !!this.product(),
      shareState: this.shareState(),
    }),
  );
  readonly editorData = computed<ProductEditorModalData>(() => {
    const base = this.modalData();
    if (this.isDuplicating() && base.product) {
      return {
        ...base,
        product: null,
        duplicateFrom: {
          ...base.product,
          stores: this.productStores(),
        },
      };
    }
    return base;
  });
  private latestSavedResult: { product: Product; isNew: boolean } | null = null;

  private subs = new Subscription();

  // Gallery state
  readonly activePhotoIndex = signal<number>(0);

  readonly customFieldsCollapseThreshold = 4;

  // Minor collapsible sections (collapsed by default)
  readonly minorSections = {
    stores: false,
    mealie: false,
    customFields: false,
    ratings: false,
  };

  // Async metadata state
  readonly isMealieConfigured = signal<boolean>(false);
  readonly mealieUrl = signal<string>('');
  readonly mealieRecipes = signal<MealieRecipeSummary[]>([]);
  readonly mealieFoods = signal<MealieLinkedFood[]>([]);
  readonly isLoadingMealie = signal<boolean>(false);
  readonly isRefreshingMealie = signal<boolean>(false);
  readonly mealieError = signal<string | null>(null);
  readonly productStores = signal<ProductStore[]>([]);
  readonly customFieldDefinitions = signal<ProductCustomField[]>([]);
  readonly foodTypes = signal<FoodType[]>([]);
  readonly myRating = signal<number | null>(null);
  readonly householdMemberCount = signal<number>(1);
  readonly otherMembersRatings = signal<ProductMemberRatingDto[]>([]);
  readonly ratingStatusText = signal<string | null>(null);

  // Derived product & lookup values
  readonly product = computed<Product | null>(() => this.modalData().product ?? null);

  readonly photos = computed<PhotoItem[]>(() => {
    const p = this.product();
    if (!p?.pictureFileNames || !Array.isArray(p.pictureFileNames)) return [];
    return p.pictureFileNames
      .filter((fn) => !!fn)
      .map((fn) => ({
        fileName: fn,
        url: `/api/products/pictures/${fn}`,
        isNew: false,
      }));
  });

  readonly activePhoto = computed<PhotoItem | null>(() => {
    const list = this.photos();
    if (list.length === 0) return null;
    const idx = Math.min(Math.max(0, this.activePhotoIndex()), list.length - 1);
    return list[idx] ?? null;
  });

  readonly descriptionText = computed<string>(() => (this.product()?.description ?? '').trim());

  readonly productGroupName = computed<string | null>(() => {
    const groupId = this.product()?.productGroupId;
    if (!groupId) return null;
    return this.modalData().productGroups.find((g) => g.id === groupId)?.name ?? null;
  });

  readonly parentProductName = computed<string | null>(() => {
    const parentId = this.product()?.parentProductId;
    if (!parentId) return null;
    return this.modalData().allProducts.find((p) => p.id === parentId)?.name ?? null;
  });

  readonly effectiveFoodType = computed<EffectiveProductFoodType | null>(() => {
    const p = this.product();
    const fts = this.foodTypes();
    if (!p || fts.length === 0) return null;
    const allProds = this.modalData().allProducts || [];
    const mergedProds = allProds.some((item) => item.id === p.id)
      ? allProds.map((item) => (item.id === p.id ? p : item))
      : [...allProds, p];
    const resolved = resolveEffectiveProductFoodTypeMap(mergedProds, fts);
    return resolved.get(p.id) ?? null;
  });

  readonly defaultLocation = computed<Location | null>(() => {
    const locId = this.product()?.defaultLocationId;
    if (!locId) return null;
    return this.modalData().locations.find((l) => l.id === locId) ?? null;
  });

  readonly openLocation = computed<Location | null>(() => {
    const locId = this.product()?.openLocationId;
    if (!locId) return null;
    return this.modalData().locations.find((l) => l.id === locId) ?? null;
  });

  readonly defaultStoreName = computed<string | null>(() => {
    const storeId = this.product()?.defaultStoreId;
    if (!storeId) return null;
    return this.modalData().stores.find((s) => s.id === storeId)?.name ?? null;
  });

  readonly quStockName = computed<string | null>(() => {
    const unitId = this.product()?.quStockId;
    if (!unitId) return null;
    return this.modalData().units.find((u) => u.id === unitId)?.name ?? null;
  });

  readonly hasStorageSection = computed<boolean>(() => {
    const p = this.product();
    if (!p) return false;
    return !!(this.defaultLocation() || this.openLocation() || p.moveOnOpen || this.defaultStoreName());
  });

  readonly hasStockSection = computed<boolean>(() => {
    const p = this.product();
    if (!p) return false;
    return !!(
      this.quStockName() ||
      (p.minStockAmount && p.minStockAmount > 0) ||
      p.treatOpenedAsOutOfStock ||
      p.directStockAmount !== undefined ||
      p.aggregatedStockAmount !== undefined
    );
  });

  readonly hasExpirationSection = computed<boolean>(() => {
    const p = this.product();
    if (!p) return false;
    const hasDays =
      (p.defaultBestBeforeDays ?? 0) > 0 ||
      (p.defaultBestBeforeDaysAfterOpen ?? 0) > 0 ||
      (!p.cannotBeFrozen &&
        ((p.defaultBestBeforeDaysAfterFreezing ?? 0) > 0 || (p.defaultBestBeforeDaysAfterThawing ?? 0) > 0));
    return p.dueType === 'use_by' || hasDays;
  });

  readonly filledCustomFields = computed<Array<{ field: ProductCustomField; displayValue: string }>>(() => {
    const p = this.product();
    const values = p?.customFields || {};
    const defs = this.customFieldDefinitions();
    const result: Array<{ field: ProductCustomField; displayValue: string }> = [];

    for (const field of defs) {
      const val = values[field.id];
      if (field.type === 'boolean') {
        if (val === true) {
          result.push({ field, displayValue: 'Yes' });
        }
      } else if (field.type === 'int' || field.type === 'double') {
        if (val !== null && val !== undefined && val !== '' && !Number.isNaN(Number(val))) {
          result.push({ field, displayValue: String(val) });
        }
      } else if (typeof val === 'string' && val.trim() !== '') {
        result.push({ field, displayValue: val.trim() });
      }
    }

    return result;
  });

  readonly shouldCollapseCustomFields = computed<boolean>(
    () => this.filledCustomFields().length > this.customFieldsCollapseThreshold,
  );

  readonly hasAnySpecCard = computed<boolean>(
    () =>
      this.hasStockSection() ||
      this.hasStorageSection() ||
      this.hasExpirationSection() ||
      (this.filledCustomFields().length > 0 && !this.shouldCollapseCustomFields()),
  );

  readonly configuredStores = computed<ConfiguredStoreInfo[]>(() => {
    const storeMap = new Map(this.modalData().stores.map((s) => [s.id, s.name]));
    const items: ConfiguredStoreInfo[] = [];

    for (const ps of this.productStores()) {
      const aisle = ps.aisle?.trim() || null;
      const aisleOrder = ps.aisleOrder ?? null;
      const averagePrice = ps.averagePrice ?? null;
      if (!aisle && aisleOrder === null && averagePrice === null) continue;

      const storeName = storeMap.get(ps.storeId);
      if (!storeName) continue;

      items.push({
        storeId: ps.storeId,
        storeName,
        aisle,
        aisleOrder,
        averagePrice,
      });
    }

    return items.sort((a, b) => a.storeName.localeCompare(b.storeName));
  });

  readonly linkedFoods = computed<MealieLinkedFood[]>(() => this.product()?.mealieFoods ?? []);
  readonly linkedRecipes = computed<MealieLinkedRecipe[]>(() => this.product()?.mealieRecipes ?? []);

  readonly inheritedFoods = computed<MealieLinkedFood[]>(() => {
    const parentId = this.product()?.parentProductId;
    const allProducts = this.modalData().allProducts;
    if (!parentId || !allProducts) return [];
    const foods: MealieLinkedFood[] = [];
    const visited = new Set<string>();
    let currId: string | null | undefined = parentId;
    const productsMap = new Map<string, Product>(allProducts.map((p) => [p.id, p]));

    while (currId && !visited.has(currId)) {
      visited.add(currId);
      const parent = productsMap.get(currId);
      if (!parent) break;
      if (parent.mealieFoods && Array.isArray(parent.mealieFoods)) {
        for (const f of parent.mealieFoods) {
          if (!foods.some((item) => item.id === f.id)) {
            foods.push(f);
          }
        }
      }
      currId = parent.parentProductId;
    }
    return foods;
  });

  readonly inheritedRecipes = computed<MealieLinkedRecipe[]>(() => {
    const parentId = this.product()?.parentProductId;
    const allProducts = this.modalData().allProducts;
    if (!parentId || !allProducts) return [];
    const recipes: MealieLinkedRecipe[] = [];
    const visited = new Set<string>();
    let currId: string | null | undefined = parentId;
    const productsMap = new Map<string, Product>(allProducts.map((p) => [p.id, p]));

    while (currId && !visited.has(currId)) {
      visited.add(currId);
      const parent = productsMap.get(currId);
      if (!parent) break;
      if (parent.mealieRecipes && Array.isArray(parent.mealieRecipes)) {
        for (const r of parent.mealieRecipes) {
          if (!recipes.some((item) => item.id === r.id)) {
            recipes.push(r);
          }
        }
      }
      currId = parent.parentProductId;
    }
    return recipes;
  });

  readonly hasMealieLinks = computed<boolean>(
    () =>
      this.isMealieConfigured() &&
      (this.mealieRecipes().length > 0 ||
        this.mealieFoods().length > 0 ||
        this.linkedFoods().length > 0 ||
        this.linkedRecipes().length > 0 ||
        this.inheritedFoods().length > 0 ||
        this.inheritedRecipes().length > 0),
  );

  readonly mealieBadge = computed<string>(() => {
    const recipeCount = this.mealieRecipes().length;
    if (recipeCount > 0) {
      return `${recipeCount} ${recipeCount === 1 ? 'recipe' : 'recipes'}`;
    }
    const directCount = this.linkedFoods().length + this.linkedRecipes().length;
    const inheritedCount = this.inheritedFoods().length + this.inheritedRecipes().length;
    if (directCount === 0 && inheritedCount === 0) return '';
    if (inheritedCount > 0) {
      return `${directCount} linked (+${inheritedCount} inherited)`;
    }
    return `${directCount} linked`;
  });

  readonly ratedOtherMembers = computed<ProductMemberRatingDto[]>(() =>
    this.otherMembersRatings().filter((m) => m.rating !== null),
  );

  readonly showOtherMembersRatings = computed<boolean>(
    () => this.householdMemberCount() > 1 && this.ratedOtherMembers().length > 0,
  );

  readonly otherRatingsBadge = computed<string>(() => {
    const others = this.otherMembersRatings();
    if (others.length === 0) return '';
    return `${this.ratedOtherMembers().length}/${others.length} rated`;
  });

  ngOnInit(): void {
    if (!this.data()) {
      this.loadInfoMetadata();
    }

    if (this.dialogRef) {
      this.subs.add(
        this.dialogRef.backdropClick.subscribe(() => {
          this.handleDismiss();
        }),
      );

      this.subs.add(
        this.dialogRef.keydownEvents.subscribe((e: KeyboardEvent) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            this.handleDismiss();
          }
        }),
      );
    }
  }

  ngOnDestroy(): void {
    if (this.shareResetTimer) {
      clearTimeout(this.shareResetTimer);
      this.shareResetTimer = null;
    }
    this.subs.unsubscribe();
  }

  private loadInfoMetadata(): void {
    const p = this.product();
    if (!p) {
      this.lastLoadedProductId = null;
      return;
    }
    this.lastLoadedProductId = p.id ?? null;

    this.activePhotoIndex.set(0);

    if (p.stores && Array.isArray(p.stores)) {
      this.productStores.set(p.stores);
    } else if (typeof this.api.getProductStores === 'function' && p.id) {
      this.api
        .getProductStores(p.id)
        .then((storesList) => this.productStores.set(storesList ?? []))
        .catch(() => this.productStores.set([]));
    }

    if (typeof this.api.getMealieStatus === 'function') {
      void this.loadMealieRecipes(false);
    }

    if (typeof this.api.getProductCustomFields === 'function') {
      this.api
        .getProductCustomFields()
        .then((fields) => this.customFieldDefinitions.set([...(fields || [])].sort(compareByNumericOrder)))
        .catch(() => this.customFieldDefinitions.set([]));
    }

    if (typeof this.api.getFoodTypes === 'function') {
      this.api
        .getFoodTypes()
        .then((fts) => this.foodTypes.set([...(fts || [])].sort(compareByNumericOrder)))
        .catch(() => this.foodTypes.set([]));
    }

    if (p.id && typeof this.api.getProductRatings === 'function') {
      this.api
        .getProductRatings(p.id)
        .then((res) => {
          this.myRating.set(res.myRating);
          this.householdMemberCount.set(res.memberCount);
          this.otherMembersRatings.set(res.otherMembersRatings ?? []);
        })
        .catch(() => {});
    }
  }

  async loadMealieRecipes(forceRefresh = false): Promise<void> {
    const p = this.product();
    if (!p?.id || typeof this.api.getMealieStatus !== 'function') return;

    if (forceRefresh) {
      this.isRefreshingMealie.set(true);
    } else {
      this.isLoadingMealie.set(true);
    }
    this.mealieError.set(null);
    this.mealieFoods.set(p.mealieFoods ? [...p.mealieFoods] : []);

    try {
      const status = await this.api.getMealieStatus();
      this.isMealieConfigured.set(!!status?.configured);
      if (status?.configured) {
        this.mealieUrl.set(status.mealieUrl || '');
        if (typeof this.api.getProductMealieRecipes === 'function') {
          const res = await this.api.getProductMealieRecipes(p.id, forceRefresh);
          this.mealieRecipes.set(res.recipes || []);
          this.mealieFoods.set(res.foods || []);
          if (res.mealieUrl) {
            this.mealieUrl.set(res.mealieUrl);
          }
        }
      }
    } catch (err: any) {
      this.mealieError.set(err?.error?.message || err?.message || 'Failed to load Mealie recipes');
    } finally {
      this.isLoadingMealie.set(false);
      this.isRefreshingMealie.set(false);
    }
  }

  selectPhoto(index: number): void {
    this.activePhotoIndex.set(index);
  }

  async onFoodTypeChange(foodTypeId: string | null): Promise<void> {
    const p = this.product();
    if (!p?.id || typeof this.api.updateProduct !== 'function') return;
    const normalizedId = foodTypeId || null;
    const updatedProduct: Product = { ...p, foodTypeId: normalizedId };
    this.modalData.update((curr) => ({
      ...curr,
      product: updatedProduct,
      allProducts: (curr.allProducts || []).map((item) => (item.id === p.id ? updatedProduct : item)),
    }));
    this.latestSavedResult = { product: updatedProduct, isNew: false };
    try {
      await this.api.updateProduct(p.id, { foodTypeId: normalizedId });
    } catch {
      // Revert on failure
      this.modalData.update((curr) => ({
        ...curr,
        product: p,
        allProducts: (curr.allProducts || []).map((item) => (item.id === p.id ? p : item)),
      }));
    }
  }

  async onMyRatingChange(rating: number | null): Promise<void> {
    const p = this.product();
    if (!p?.id || typeof this.api.setProductRating !== 'function') return;

    const previous = this.myRating();
    this.myRating.set(rating);
    this.ratingStatusText.set(null);

    try {
      await this.api.setProductRating(p.id, rating);
    } catch {
      this.myRating.set(previous);
      this.ratingStatusText.set('Failed to save');
    }
  }

  getMemberInitials(displayName: string): string {
    const parts = (displayName || '').trim().split(/\s+/);
    return (
      parts
        .map((p) => p.charAt(0))
        .join('')
        .slice(0, 2)
        .toUpperCase() || 'U'
    );
  }

  onTopbarAction(actionId: ProductInfoActionId): void {
    switch (actionId) {
      case 'relations':
        void this.openRelationsModal();
        break;
      case 'stock':
        this.openStockModal();
        break;
      case 'history':
        void this.openHistoryModal();
        break;
      case 'addToShopping':
        this.openAddToShoppingList();
        break;
      case 'duplicate':
        this.duplicateProduct();
        break;
      case 'share':
        void this.shareProduct();
        break;
      case 'edit':
        this.switchToEdit();
        break;
    }
  }

  async shareProduct(): Promise<void> {
    const p = this.product();
    if (!p?.id) return;
    const url = buildProductInfoShareUrl(p.id);
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
        throw new Error('Clipboard API unavailable');
      }
      await navigator.clipboard.writeText(url);
      this.setShareState('copied');
    } catch {
      this.setShareState('error');
    }
  }

  private setShareState(state: 'copied' | 'error'): void {
    this.shareState.set(state);
    if (this.shareResetTimer) {
      clearTimeout(this.shareResetTimer);
    }
    this.shareResetTimer = setTimeout(() => {
      this.shareState.set('idle');
      this.shareResetTimer = null;
    }, 2000);
  }

  switchToEdit(): void {
    this.isDuplicating.set(false);
    if (this.isPage()) {
      void this.openEditModal();
      return;
    }
    this.mode.set('edit');
  }

  private openEditModal(): void {
    const ref = this.dialog.open(ProductEditorModalComponent, {
      disableClose: true,
      data: this.modalData(),
    });
    void firstValueFrom(ref.closed).then((res) => {
      if (res && typeof res === 'object' && 'product' in res && res.product) {
        this.onSaved(res as { product: Product; isNew: boolean });
      }
    });
  }

  duplicateProduct(): void {
    if (!this.product()) return;
    this.isDuplicating.set(true);
    this.mode.set('edit');
  }

  openAddToShoppingList(): void {
    const p = this.product();
    if (!p) return;
    this.dialog.open(ShoppingAddModalComponent, {
      disableClose: true,
      data: {
        products: this.modalData().allProducts?.length ? this.modalData().allProducts : [p],
        stores: this.modalData().stores ?? [],
        initialProduct: p,
      },
    });
  }

  openStockModal(): void {
    const p = this.product();
    if (!p) return;
    this.dialog.open(ProductStockModalComponent, {
      data: {
        product: p,
        units: this.modalData().units,
        locations: this.modalData().locations,
        allProducts: this.modalData().allProducts,
      },
    });
  }

  async openHistoryModal(): Promise<void> {
    const p = this.product();
    if (!p) return;
    const { ProductHistoryModalComponent } = await import(
      '../product-history-modal/product-history-modal.component.js'
    );
    this.dialog.open(ProductHistoryModalComponent, {
      data: { product: p },
    });
  }

  async openRelationsModal(): Promise<void> {
    const p = this.product();
    if (!p) return;
    const { ProductRelationsModalComponent } = await import(
      '../product-relations-modal/product-relations-modal.component.js'
    );
    this.dialog.open(ProductRelationsModalComponent, {
      data: {
        product: p,
        allProducts: this.modalData().allProducts,
        productGroups: this.modalData().productGroups,
        locations: this.modalData().locations,
        units: this.modalData().units,
        stores: this.modalData().stores,
      },
    });
  }

  navigateToGroupPantry(): void {
    const groupId = this.product()?.productGroupId;
    if (!groupId) return;
    this.dialog.closeAll();
    void this.router.navigate(['/pantry'], { queryParams: { group: groupId } });
  }

  onSaved(result: { product: Product; isNew: boolean }): void {
    this.latestSavedResult = result;
    this.isDuplicating.set(false);
    this.modalData.update((prev) => ({
      ...prev,
      product: result.product,
    }));
    this.mode.set('info');
    this.loadInfoMetadata();
    this.saved.emit(result);
  }

  onEditCancelled(): void {
    this.isDuplicating.set(false);
    this.mode.set('info');
  }

  handleDismiss(): void {
    if (this.mode() === 'edit') {
      this.detailView()?.cancel();
      return;
    }
    this.close();
  }

  close(): void {
    if (this.dialogRef) {
      this.dialogRef.close(this.latestSavedResult ?? false);
    } else {
      this.closed.emit();
    }
  }
}
