import { Injectable } from '@angular/core';
import { compareByName, compareByNumericOrder } from './sorting.utils.js';
import {
  DietPlan,
  DietPlanRule,
  FoodType,
  Location,
  MealPlanEntry,
  MealSet,
  NextResponseDto,
  Product,
  ProductCustomField,
  ProductGroup,
  ProductRatingSyncDto,
  QuantityUnit,
  ShoppingList,
  ShoppingListItem,
  StockHistory,
  StockItem,
  Store,
} from './models.js';

export interface SyncQueueItem {
  id: string;
  entity:
    | 'product'
    | 'product_rating'
    | 'stock'
    | 'stock_history'
    | 'shopping_item'
    | 'shopping_list'
    | 'meal_plan_entry'
    | 'meal_set'
    | 'diet_plan'
    | 'diet_plan_rule'
    | 'catalog'
    | 'picture_rotation';
  action: 'create' | 'update' | 'delete' | 'reorder';
  payload: any;
  createdAt: number;
}

const DB_NAME = 'cambusa_offline_v1';
const DB_VERSION = 7;

const STORE_PRODUCTS = 'products';
const STORE_PRODUCT_RATINGS = 'product_ratings';
const STORE_STOCK = 'stock';
const STORE_STOCK_HISTORY = 'stock_history';
const STORE_SHOPPING = 'shopping_items';
const STORE_SHOPPING_LISTS = 'shopping_lists';
const STORE_MEAL_PLAN = 'meal_plan_entries';
const STORE_MEAL_SETS = 'meal_sets';
const STORE_DIET_PLANS = 'diet_plans';
const STORE_DIET_PLAN_RULES = 'diet_plan_rules';
const STORE_QUEUE = 'sync_queue';
const STORE_META = 'meta';

@Injectable({ providedIn: 'root' })
export class OfflineStorageService {
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  readonly memoryStore = {
    products: new Map<string, Product>(),
    productRatings: new Map<string, ProductRatingSyncDto>(),
    stock: new Map<string, StockItem>(),
    stockHistory: new Map<string, StockHistory>(),
    shopping: new Map<string, ShoppingListItem>(),
    shoppingLists: new Map<string, ShoppingList>(),
    mealPlanEntries: new Map<string, MealPlanEntry>(),
    mealSets: new Map<string, MealSet>(),
    dietPlans: new Map<string, DietPlan>(),
    dietPlanRules: new Map<string, DietPlanRule>(),
    catalogs: new Map<
      string,
      {
        units: QuantityUnit[];
        groups: ProductGroup[];
        locations: Location[];
        stores: Store[];
        customFields?: ProductCustomField[];
        foodTypes?: FoodType[];
      }
    >(),
    dashboard: new Map<string, NextResponseDto>(),
    queue: [] as SyncQueueItem[],
    meta: new Map<string, any>(),
  };

  private getDB(): Promise<IDBDatabase | null> {
    if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
      return Promise.resolve(null);
    }
    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve) => {
        try {
          const request = indexedDB.open(DB_NAME, DB_VERSION);
          request.onupgradeneeded = (event) => {
            const db = (event.target as IDBOpenDBRequest).result;
            if (!db.objectStoreNames.contains(STORE_PRODUCTS)) {
              db.createObjectStore(STORE_PRODUCTS, { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains(STORE_PRODUCT_RATINGS)) {
              db.createObjectStore(STORE_PRODUCT_RATINGS, { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains(STORE_STOCK)) {
              db.createObjectStore(STORE_STOCK, { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains(STORE_STOCK_HISTORY)) {
              db.createObjectStore(STORE_STOCK_HISTORY, { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains(STORE_SHOPPING)) {
              db.createObjectStore(STORE_SHOPPING, { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains(STORE_SHOPPING_LISTS)) {
              db.createObjectStore(STORE_SHOPPING_LISTS, { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains(STORE_MEAL_PLAN)) {
              db.createObjectStore(STORE_MEAL_PLAN, { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains(STORE_MEAL_SETS)) {
              db.createObjectStore(STORE_MEAL_SETS, { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains(STORE_DIET_PLANS)) {
              db.createObjectStore(STORE_DIET_PLANS, { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains(STORE_DIET_PLAN_RULES)) {
              db.createObjectStore(STORE_DIET_PLAN_RULES, { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains(STORE_QUEUE)) {
              db.createObjectStore(STORE_QUEUE, { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains(STORE_META)) {
              db.createObjectStore(STORE_META, { keyPath: 'key' });
            }
          };
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    }
    return this.dbPromise;
  }

  // Products
  async getProducts(householdId?: string): Promise<Product[]> {
    const db = await this.getDB();
    if (!db) {
      const all = Array.from(this.memoryStore.products.values());
      return householdId ? all.filter((p) => p.householdId === householdId) : all;
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_PRODUCTS, 'readonly');
      const req = tx.objectStore(STORE_PRODUCTS).getAll();
      req.onsuccess = () => {
        const list: Product[] = req.result || [];
        resolve(householdId ? list.filter((p) => p.householdId === householdId) : list);
      };
      req.onerror = () => resolve([]);
    });
  }

  async getProduct(id: string): Promise<Product | null> {
    const db = await this.getDB();
    if (!db) return this.memoryStore.products.get(id) ?? null;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_PRODUCTS, 'readonly');
      const req = tx.objectStore(STORE_PRODUCTS).get(id);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    });
  }

  async saveProducts(products: Product[]): Promise<void> {
    if (products.length === 0) return;

    const db = await this.getDB();
    if (!db) {
      for (const p of products) {
        const existing = this.memoryStore.products.get(p.id);
        const merged = p.stores === undefined && existing?.stores ? { ...p, stores: existing.stores } : p;
        this.memoryStore.products.set(p.id, merged);
      }
      return;
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_PRODUCTS, 'readwrite');
      const store = tx.objectStore(STORE_PRODUCTS);
      for (const p of products) {
        const memExisting = this.memoryStore.products.get(p.id);
        if (p.stores === undefined) {
          const req = store.get(p.id);
          req.onsuccess = () => {
            const dbExisting = req.result as Product | undefined;
            const stores = dbExisting?.stores ?? memExisting?.stores;
            const merged = stores ? { ...p, stores } : p;
            this.memoryStore.products.set(p.id, merged);
            store.put(merged);
          };
          req.onerror = () => {
            this.memoryStore.products.set(p.id, p);
            store.put(p);
          };
        } else {
          this.memoryStore.products.set(p.id, p);
          store.put(p);
        }
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async putProduct(product: Product): Promise<void> {
    this.memoryStore.products.set(product.id, product);
    const db = await this.getDB();
    if (!db) return;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_PRODUCTS, 'readwrite');
      tx.objectStore(STORE_PRODUCTS).put(product);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async deleteProduct(id: string): Promise<void> {
    this.memoryStore.products.delete(id);
    const db = await this.getDB();
    if (!db) return;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_PRODUCTS, 'readwrite');
      tx.objectStore(STORE_PRODUCTS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  /**
   * Cleans up local cascade-dependent records (stock, shopping items, meal plan entries,
   * ratings, and child product parent links) when a product is deleted.
   */
  async deleteProductRelatedData(productId: string): Promise<void> {
    for (const p of this.memoryStore.products.values()) {
      if (p.parentProductId === productId) {
        p.parentProductId = null;
      }
    }
    for (const [id, item] of this.memoryStore.stock.entries()) {
      if (item.productId === productId) {
        this.memoryStore.stock.delete(id);
      }
    }
    for (const [id, item] of this.memoryStore.shopping.entries()) {
      if (item.productId === productId) {
        this.memoryStore.shopping.delete(id);
      }
    }
    for (const [id, entry] of this.memoryStore.mealPlanEntries.entries()) {
      if (entry.productId === productId) {
        this.memoryStore.mealPlanEntries.delete(id);
      }
    }
    for (const [id, entry] of this.memoryStore.stockHistory.entries()) {
      if (entry.productId === productId) {
        this.memoryStore.stockHistory.delete(id);
      }
    }

    await this.deleteProductRatingsByProduct(productId);

    const db = await this.getDB();
    if (!db) return;

    return new Promise((resolve) => {
      const tx = db.transaction(
        [STORE_PRODUCTS, STORE_STOCK, STORE_STOCK_HISTORY, STORE_SHOPPING, STORE_MEAL_PLAN],
        'readwrite',
      );

      const productsStore = tx.objectStore(STORE_PRODUCTS);
      const productsReq = productsStore.getAll();
      productsReq.onsuccess = () => {
        const list: Product[] = productsReq.result || [];
        for (const p of list) {
          if (p.parentProductId === productId) {
            productsStore.put({ ...p, parentProductId: null });
          }
        }
      };

      const deleteByProductId = (storeName: string) => {
        const store = tx.objectStore(storeName);
        const req = store.getAll();
        req.onsuccess = () => {
          const list: Array<{ id: string; productId?: string | null }> = req.result || [];
          for (const item of list) {
            if (item.productId === productId) {
              store.delete(item.id);
            }
          }
        };
      };

      deleteByProductId(STORE_STOCK);
      deleteByProductId(STORE_STOCK_HISTORY);
      deleteByProductId(STORE_SHOPPING);
      deleteByProductId(STORE_MEAL_PLAN);

      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  // Stock
  async getStock(householdId?: string): Promise<StockItem[]> {
    const db = await this.getDB();
    if (!db) {
      const all = Array.from(this.memoryStore.stock.values());
      return householdId ? all.filter((s) => s.householdId === householdId) : all;
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_STOCK, 'readonly');
      const req = tx.objectStore(STORE_STOCK).getAll();
      req.onsuccess = () => {
        const list: StockItem[] = req.result || [];
        resolve(householdId ? list.filter((s) => s.householdId === householdId) : list);
      };
      req.onerror = () => resolve([]);
    });
  }

  async getStockItem(id: string): Promise<StockItem | null> {
    const db = await this.getDB();
    if (!db) return this.memoryStore.stock.get(id) ?? null;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_STOCK, 'readonly');
      const req = tx.objectStore(STORE_STOCK).get(id);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    });
  }

  async saveStock(items: StockItem[]): Promise<void> {
    for (const s of items) {
      this.memoryStore.stock.set(s.id, s);
    }
    const db = await this.getDB();
    if (!db) return;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_STOCK, 'readwrite');
      const store = tx.objectStore(STORE_STOCK);
      for (const s of items) {
        store.put(s);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async putStockItem(item: StockItem): Promise<void> {
    this.memoryStore.stock.set(item.id, item);
    const db = await this.getDB();
    if (!db) return;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_STOCK, 'readwrite');
      tx.objectStore(STORE_STOCK).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async deleteStockItem(id: string): Promise<void> {
    this.memoryStore.stock.delete(id);
    const db = await this.getDB();
    if (!db) return;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_STOCK, 'readwrite');
      tx.objectStore(STORE_STOCK).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  // Stock History
  async getStockHistory(householdId?: string, productId?: string): Promise<StockHistory[]> {
    const sortDesc = (items: StockHistory[]) =>
      items.sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());

    const db = await this.getDB();
    if (!db) {
      let all = Array.from(this.memoryStore.stockHistory.values());
      if (householdId) all = all.filter((h) => h.householdId === householdId);
      if (productId) all = all.filter((h) => h.productId === productId);
      return sortDesc(all);
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_STOCK_HISTORY, 'readonly');
      const req = tx.objectStore(STORE_STOCK_HISTORY).getAll();
      req.onsuccess = () => {
        let all: StockHistory[] = req.result || [];
        if (householdId) all = all.filter((h) => h.householdId === householdId);
        if (productId) all = all.filter((h) => h.productId === productId);
        resolve(sortDesc(all));
      };
      req.onerror = () => resolve([]);
    });
  }

  async saveStockHistory(entries: StockHistory[]): Promise<void> {
    for (const h of entries) {
      this.memoryStore.stockHistory.set(h.id, h);
    }
    const db = await this.getDB();
    if (!db) return;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_STOCK_HISTORY, 'readwrite');
      const store = tx.objectStore(STORE_STOCK_HISTORY);
      for (const h of entries) {
        store.put(h);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async putStockHistory(entry: StockHistory): Promise<void> {
    this.memoryStore.stockHistory.set(entry.id, entry);
    const db = await this.getDB();
    if (!db) return;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_STOCK_HISTORY, 'readwrite');
      tx.objectStore(STORE_STOCK_HISTORY).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async deleteStockHistory(id: string): Promise<void> {
    this.memoryStore.stockHistory.delete(id);
    const db = await this.getDB();
    if (!db) return;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_STOCK_HISTORY, 'readwrite');
      tx.objectStore(STORE_STOCK_HISTORY).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  // Shopping Items
  async getShoppingItems(listId?: string, householdId?: string): Promise<ShoppingListItem[]> {
    const db = await this.getDB();
    if (!db) {
      let all = Array.from(this.memoryStore.shopping.values());
      if (householdId) all = all.filter((i) => i.householdId === householdId);
      if (listId) all = all.filter((i) => i.shoppingListId === listId);
      return all;
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_SHOPPING, 'readonly');
      const req = tx.objectStore(STORE_SHOPPING).getAll();
      req.onsuccess = () => {
        let list: ShoppingListItem[] = req.result || [];
        if (householdId) list = list.filter((i) => i.householdId === householdId);
        if (listId) list = list.filter((i) => i.shoppingListId === listId);
        resolve(list);
      };
      req.onerror = () => resolve([]);
    });
  }

  async getShoppingItem(id: string): Promise<ShoppingListItem | null> {
    const db = await this.getDB();
    if (!db) return this.memoryStore.shopping.get(id) ?? null;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_SHOPPING, 'readonly');
      const req = tx.objectStore(STORE_SHOPPING).get(id);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    });
  }

  async saveShoppingItems(items: ShoppingListItem[]): Promise<void> {
    for (const item of items) {
      this.memoryStore.shopping.set(item.id, item);
    }
    const db = await this.getDB();
    if (!db) return;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_SHOPPING, 'readwrite');
      const store = tx.objectStore(STORE_SHOPPING);
      for (const item of items) {
        store.put(item);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async putShoppingItem(item: ShoppingListItem): Promise<void> {
    this.memoryStore.shopping.set(item.id, item);
    const db = await this.getDB();
    if (!db) return;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_SHOPPING, 'readwrite');
      tx.objectStore(STORE_SHOPPING).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async deleteShoppingItem(id: string): Promise<void> {
    this.memoryStore.shopping.delete(id);
    const db = await this.getDB();
    if (!db) return;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_SHOPPING, 'readwrite');
      tx.objectStore(STORE_SHOPPING).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  // Shopping Lists
  async getShoppingLists(householdId?: string): Promise<ShoppingList[]> {
    const db = await this.getDB();
    if (!db) {
      const all = Array.from(this.memoryStore.shoppingLists.values());
      const res = householdId ? all.filter((l) => l.householdId === householdId) : all;
      return res.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_SHOPPING_LISTS, 'readonly');
      const req = tx.objectStore(STORE_SHOPPING_LISTS).getAll();
      req.onsuccess = () => {
        let list: ShoppingList[] = req.result || [];
        if (householdId) list = list.filter((l) => l.householdId === householdId);
        list.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
        resolve(list);
      };
      req.onerror = () => resolve([]);
    });
  }

  async getShoppingList(id: string): Promise<ShoppingList | null> {
    const db = await this.getDB();
    if (!db) return this.memoryStore.shoppingLists.get(id) ?? null;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_SHOPPING_LISTS, 'readonly');
      const req = tx.objectStore(STORE_SHOPPING_LISTS).get(id);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    });
  }

  async saveShoppingLists(lists: ShoppingList[]): Promise<void> {
    for (const l of lists) {
      this.memoryStore.shoppingLists.set(l.id, l);
    }
    const db = await this.getDB();
    if (!db) return;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_SHOPPING_LISTS, 'readwrite');
      const store = tx.objectStore(STORE_SHOPPING_LISTS);
      for (const l of lists) {
        store.put(l);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async putShoppingList(list: ShoppingList): Promise<void> {
    this.memoryStore.shoppingLists.set(list.id, list);
    const db = await this.getDB();
    if (!db) return;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_SHOPPING_LISTS, 'readwrite');
      tx.objectStore(STORE_SHOPPING_LISTS).put(list);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async deleteShoppingList(id: string): Promise<void> {
    this.memoryStore.shoppingLists.delete(id);
    const db = await this.getDB();
    if (!db) return;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_SHOPPING_LISTS, 'readwrite');
      tx.objectStore(STORE_SHOPPING_LISTS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  // Catalogs
  async getCatalogs(householdId?: string): Promise<{
    units: QuantityUnit[];
    groups: ProductGroup[];
    locations: Location[];
    stores: Store[];
    customFields: ProductCustomField[];
    foodTypes: FoodType[];
  }> {
    const key = householdId ? `catalogs_${householdId}` : 'catalogs_default';
    const cached = await this.getMeta(key);
    if (cached) {
      return {
        units: [...(cached.units || [])].sort(compareByName),
        groups: [...(cached.groups || [])].sort(compareByName),
        locations: [...(cached.locations || [])].sort(compareByName),
        stores: [...(cached.stores || [])].sort(compareByName),
        customFields: [...(cached.customFields || [])].sort(compareByNumericOrder),
        foodTypes: [...(cached.foodTypes || [])].sort(compareByNumericOrder),
      };
    }
    const mem = this.memoryStore.catalogs.get(key);
    if (mem) {
      return {
        units: [...mem.units].sort(compareByName),
        groups: [...mem.groups].sort(compareByName),
        locations: [...mem.locations].sort(compareByName),
        stores: [...mem.stores].sort(compareByName),
        customFields: [...(mem.customFields || [])].sort(compareByNumericOrder),
        foodTypes: [...(mem.foodTypes || [])].sort(compareByNumericOrder),
      };
    }
    return {
      units: [],
      groups: [],
      locations: [],
      stores: [],
      customFields: [],
      foodTypes: [],
    };
  }

  private mergeCatalogList<T extends { id: string; name?: string | null }>(
    existing: T[],
    incoming: T[] | undefined,
    replace: boolean,
  ): T[] {
    if (!incoming) return [...existing].sort(compareByName);
    if (replace) return [...incoming].sort(compareByName);
    if (incoming.length === 0) return [...existing].sort(compareByName);

    const map = new Map<string, T>();
    for (const item of existing) {
      map.set(item.id, item);
    }
    for (const item of incoming) {
      const prev = map.get(item.id);
      map.set(item.id, prev ? { ...prev, ...item } : item);
    }
    return Array.from(map.values()).sort(compareByName);
  }

  async saveCatalogs(
    householdId: string,
    catalogs: {
      units?: QuantityUnit[];
      groups?: ProductGroup[];
      locations?: Location[];
      stores?: Store[];
      customFields?: ProductCustomField[];
      foodTypes?: FoodType[];
    },
    options?: { replace?: boolean },
  ): Promise<void> {
    const key = `catalogs_${householdId}`;
    const existing = await this.getCatalogs(householdId);
    const replace = Boolean(options?.replace);
    const mergedCustomFields = (() => {
      const incoming = catalogs.customFields;
      if (!incoming) return [...existing.customFields].sort(compareByNumericOrder);
      if (replace) return [...incoming].sort(compareByNumericOrder);
      if (incoming.length === 0) return [...existing.customFields].sort(compareByNumericOrder);
      const map = new Map<string, ProductCustomField>();
      for (const item of existing.customFields) map.set(item.id, item);
      for (const item of incoming) {
        const prev = map.get(item.id);
        map.set(item.id, prev ? { ...prev, ...item } : item);
      }
      return Array.from(map.values()).sort(compareByNumericOrder);
    })();
    const mergedFoodTypes = (() => {
      const incoming = catalogs.foodTypes;
      if (!incoming) return [...existing.foodTypes].sort(compareByNumericOrder);
      if (replace) return [...incoming].sort(compareByNumericOrder);
      if (incoming.length === 0) return [...existing.foodTypes].sort(compareByNumericOrder);
      const map = new Map<string, FoodType>();
      for (const item of existing.foodTypes) map.set(item.id, item);
      for (const item of incoming) {
        const prev = map.get(item.id);
        map.set(item.id, prev ? { ...prev, ...item } : item);
      }
      return Array.from(map.values()).sort(compareByNumericOrder);
    })();
    const merged = {
      units: this.mergeCatalogList(existing.units, catalogs.units, replace),
      groups: this.mergeCatalogList(existing.groups, catalogs.groups, replace),
      locations: this.mergeCatalogList(existing.locations, catalogs.locations, replace),
      stores: this.mergeCatalogList(existing.stores, catalogs.stores, replace),
      customFields: mergedCustomFields,
      foodTypes: mergedFoodTypes,
    };
    this.memoryStore.catalogs.set(key, merged);
    await this.setMeta(key, merged);
  }

  async removeCatalogItem(householdId: string, entityType: string, id: string): Promise<void> {
    const cat = await this.getCatalogs(householdId);
    if (entityType === 'unit' || entityType === 'quantity_unit') {
      await this.saveCatalogs(householdId, { units: cat.units.filter((u) => u.id !== id) }, { replace: true });
    } else if (entityType === 'group' || entityType === 'product_group') {
      await this.saveCatalogs(householdId, { groups: cat.groups.filter((g) => g.id !== id) }, { replace: true });
    } else if (entityType === 'location') {
      await this.saveCatalogs(householdId, { locations: cat.locations.filter((l) => l.id !== id) }, { replace: true });
    } else if (entityType === 'store') {
      await this.saveCatalogs(householdId, { stores: cat.stores.filter((s) => s.id !== id) }, { replace: true });
    } else if (entityType === 'product_custom_field') {
      await this.saveCatalogs(
        householdId,
        { customFields: cat.customFields.filter((f) => f.id !== id) },
        { replace: true },
      );
    } else if (entityType === 'food_type') {
      await this.saveCatalogs(
        householdId,
        { foodTypes: cat.foodTypes.filter((ft) => ft.id !== id) },
        { replace: true },
      );
    }
  }

  // Dashboard Cache
  async getDashboardData(householdId: string): Promise<NextResponseDto | null> {
    const inMem = this.memoryStore.dashboard.get(householdId);
    if (inMem) return inMem;
    const fromMeta = await this.getMeta(`dashboard_${householdId}`);
    if (fromMeta) {
      this.memoryStore.dashboard.set(householdId, fromMeta);
      return fromMeta;
    }
    return null;
  }

  async saveDashboardData(householdId: string, data: NextResponseDto): Promise<void> {
    this.memoryStore.dashboard.set(householdId, data);
    await this.setMeta(`dashboard_${householdId}`, data);
  }

  async invalidateDashboardData(householdId?: string): Promise<void> {
    if (householdId) {
      this.memoryStore.dashboard.delete(householdId);
      await this.deleteMeta(`dashboard_${householdId}`);
      return;
    }

    this.memoryStore.dashboard.clear();
    const keys = Array.from(this.memoryStore.meta.keys()).filter((k) => k.startsWith('dashboard_'));
    for (const key of keys) {
      await this.deleteMeta(key);
    }
  }

  // Queue
  async enqueue(action: Omit<SyncQueueItem, 'id' | 'createdAt'>): Promise<void> {
    const item: SyncQueueItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ...action,
      createdAt: Date.now(),
    };

    const db = await this.getDB();
    if (!db) {
      this.memoryStore.queue.push(item);
      return;
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_QUEUE, 'readwrite');
      tx.objectStore(STORE_QUEUE).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async getQueue(): Promise<SyncQueueItem[]> {
    const db = await this.getDB();
    if (!db) {
      return [...this.memoryStore.queue];
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_QUEUE, 'readonly');
      const req = tx.objectStore(STORE_QUEUE).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
  }

  async removeQueueItem(id: string): Promise<void> {
    const db = await this.getDB();
    if (!db) {
      this.memoryStore.queue = this.memoryStore.queue.filter((q) => q.id !== id);
      return;
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_QUEUE, 'readwrite');
      tx.objectStore(STORE_QUEUE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async clearQueue(): Promise<void> {
    this.memoryStore.queue = [];
    const db = await this.getDB();
    if (!db) return;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_QUEUE, 'readwrite');
      tx.objectStore(STORE_QUEUE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async clearAllStores(): Promise<void> {
    this.memoryStore.products.clear();
    this.memoryStore.productRatings.clear();
    this.memoryStore.stock.clear();
    this.memoryStore.stockHistory.clear();
    this.memoryStore.shopping.clear();
    this.memoryStore.shoppingLists.clear();
    this.memoryStore.mealPlanEntries.clear();
    this.memoryStore.mealSets.clear();
    this.memoryStore.dietPlans.clear();
    this.memoryStore.dietPlanRules.clear();
    this.memoryStore.catalogs.clear();
    this.memoryStore.dashboard.clear();
    this.memoryStore.queue = [];
    this.memoryStore.meta.clear();

    const db = await this.getDB();
    if (!db) return;

    return new Promise((resolve) => {
      const stores = [
        STORE_PRODUCTS,
        STORE_PRODUCT_RATINGS,
        STORE_STOCK,
        STORE_STOCK_HISTORY,
        STORE_SHOPPING,
        STORE_SHOPPING_LISTS,
        STORE_MEAL_PLAN,
        STORE_MEAL_SETS,
        STORE_DIET_PLANS,
        STORE_DIET_PLAN_RULES,
        STORE_QUEUE,
        STORE_META,
      ];
      const tx = db.transaction(stores, 'readwrite');
      for (const s of stores) {
        tx.objectStore(s).clear();
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  // Product Ratings
  async getProductRatings(householdId: string, productId?: string): Promise<ProductRatingSyncDto[]> {
    const db = await this.getDB();
    if (!db) {
      const all = Array.from(this.memoryStore.productRatings.values());
      return all.filter(
        (r) => r.householdId === householdId && (!productId || r.productId === productId),
      );
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_PRODUCT_RATINGS, 'readonly');
      const req = tx.objectStore(STORE_PRODUCT_RATINGS).getAll();
      req.onsuccess = () => {
        const list: ProductRatingSyncDto[] = req.result || [];
        resolve(
          list.filter(
            (r) => r.householdId === householdId && (!productId || r.productId === productId),
          ),
        );
      };
      req.onerror = () => resolve([]);
    });
  }

  async saveProductRating(rating: ProductRatingSyncDto): Promise<void> {
    const db = await this.getDB();
    if (!db) {
      this.memoryStore.productRatings.set(rating.id, rating);
      return;
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_PRODUCT_RATINGS, 'readwrite');
      tx.objectStore(STORE_PRODUCT_RATINGS).put(rating);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async saveProductRatings(ratings: ProductRatingSyncDto[]): Promise<void> {
    if (ratings.length === 0) return;
    const db = await this.getDB();
    if (!db) {
      for (const r of ratings) {
        this.memoryStore.productRatings.set(r.id, r);
      }
      return;
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_PRODUCT_RATINGS, 'readwrite');
      const store = tx.objectStore(STORE_PRODUCT_RATINGS);
      for (const r of ratings) {
        store.put(r);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async deleteProductRatingsByProduct(productId: string): Promise<void> {
    const db = await this.getDB();
    if (!db) {
      for (const [id, r] of this.memoryStore.productRatings.entries()) {
        if (r.productId === productId) {
          this.memoryStore.productRatings.delete(id);
        }
      }
      return;
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_PRODUCT_RATINGS, 'readwrite');
      const store = tx.objectStore(STORE_PRODUCT_RATINGS);
      const req = store.getAll();
      req.onsuccess = () => {
        const list: ProductRatingSyncDto[] = req.result || [];
        for (const r of list) {
          if (r.productId === productId) {
            store.delete(r.id);
          }
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  // Meta
  async getMeta(key: string): Promise<any> {
    const db = await this.getDB();
    if (!db) return this.memoryStore.meta.get(key) ?? null;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).get(key);
      req.onsuccess = () => resolve(req.result?.value ?? null);
      req.onerror = () => resolve(null);
    });
  }

  async setMeta(key: string, value: any): Promise<void> {
    this.memoryStore.meta.set(key, value);
    const db = await this.getDB();
    if (!db) return;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_META, 'readwrite');
      tx.objectStore(STORE_META).put({ key, value });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async deleteMeta(key: string): Promise<void> {
    this.memoryStore.meta.delete(key);
    const db = await this.getDB();
    if (!db) return;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_META, 'readwrite');
      tx.objectStore(STORE_META).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  // Meal Plan Entries
  async getMealPlanEntries(householdId?: string): Promise<MealPlanEntry[]> {
    const db = await this.getDB();
    if (!db) {
      const all = Array.from(this.memoryStore.mealPlanEntries.values());
      return householdId ? all.filter((e) => e.householdId === householdId) : all;
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_MEAL_PLAN, 'readonly');
      const req = tx.objectStore(STORE_MEAL_PLAN).getAll();
      req.onsuccess = () => {
        const list: MealPlanEntry[] = req.result || [];
        resolve(householdId ? list.filter((e) => e.householdId === householdId) : list);
      };
      req.onerror = () => resolve([]);
    });
  }

  async putMealPlanEntry(entry: MealPlanEntry): Promise<void> {
    const db = await this.getDB();
    if (!db) {
      this.memoryStore.mealPlanEntries.set(entry.id, entry);
      return;
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_MEAL_PLAN, 'readwrite');
      tx.objectStore(STORE_MEAL_PLAN).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async saveMealPlanEntries(entries: MealPlanEntry[]): Promise<void> {
    const db = await this.getDB();
    if (!db) {
      for (const e of entries) {
        this.memoryStore.mealPlanEntries.set(e.id, e);
      }
      return;
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_MEAL_PLAN, 'readwrite');
      const store = tx.objectStore(STORE_MEAL_PLAN);
      for (const e of entries) {
        store.put(e);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async deleteMealPlanEntry(id: string): Promise<void> {
    const db = await this.getDB();
    if (!db) {
      this.memoryStore.mealPlanEntries.delete(id);
      return;
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_MEAL_PLAN, 'readwrite');
      tx.objectStore(STORE_MEAL_PLAN).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  // Meal Sets
  async getMealSets(householdId?: string): Promise<MealSet[]> {
    const db = await this.getDB();
    if (!db) {
      const all = Array.from(this.memoryStore.mealSets.values());
      const filtered = householdId ? all.filter((s) => s.householdId === householdId) : all;
      return filtered.sort(compareByName);
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_MEAL_SETS, 'readonly');
      const req = tx.objectStore(STORE_MEAL_SETS).getAll();
      req.onsuccess = () => {
        const list: MealSet[] = req.result || [];
        const filtered = householdId ? list.filter((s) => s.householdId === householdId) : list;
        resolve(filtered.sort(compareByName));
      };
      req.onerror = () => resolve([]);
    });
  }

  async putMealSet(mealSet: MealSet): Promise<void> {
    const db = await this.getDB();
    if (!db) {
      this.memoryStore.mealSets.set(mealSet.id, mealSet);
      return;
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_MEAL_SETS, 'readwrite');
      tx.objectStore(STORE_MEAL_SETS).put(mealSet);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async saveMealSets(mealSets: MealSet[]): Promise<void> {
    const db = await this.getDB();
    if (!db) {
      for (const s of mealSets) {
        this.memoryStore.mealSets.set(s.id, s);
      }
      return;
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_MEAL_SETS, 'readwrite');
      const store = tx.objectStore(STORE_MEAL_SETS);
      for (const s of mealSets) {
        store.put(s);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async deleteMealSet(id: string): Promise<void> {
    const db = await this.getDB();
    if (!db) {
      this.memoryStore.mealSets.delete(id);
      return;
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_MEAL_SETS, 'readwrite');
      tx.objectStore(STORE_MEAL_SETS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  // Per-User Diet Plans & Rules
  async getDietPlans(householdId?: string, userId?: string): Promise<DietPlan[]> {
    const db = await this.getDB();
    const filterFn = (p: DietPlan) =>
      (!householdId || p.householdId === householdId) && (!userId || p.userId === userId);

    if (!db) {
      return Array.from(this.memoryStore.dietPlans.values()).filter(filterFn);
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_DIET_PLANS, 'readonly');
      const req = tx.objectStore(STORE_DIET_PLANS).getAll();
      req.onsuccess = () => {
        const list: DietPlan[] = req.result || [];
        resolve(list.filter(filterFn));
      };
      req.onerror = () => resolve([]);
    });
  }

  async putDietPlan(plan: DietPlan): Promise<void> {
    const db = await this.getDB();
    if (!db) {
      this.memoryStore.dietPlans.set(plan.id, plan);
      return;
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_DIET_PLANS, 'readwrite');
      tx.objectStore(STORE_DIET_PLANS).put(plan);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async saveDietPlans(plans: DietPlan[]): Promise<void> {
    if (plans.length === 0) return;
    const db = await this.getDB();
    if (!db) {
      for (const p of plans) {
        this.memoryStore.dietPlans.set(p.id, p);
      }
      return;
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_DIET_PLANS, 'readwrite');
      const store = tx.objectStore(STORE_DIET_PLANS);
      for (const p of plans) {
        store.put(p);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async deleteDietPlan(id: string): Promise<void> {
    const db = await this.getDB();
    if (!db) {
      this.memoryStore.dietPlans.delete(id);
      return;
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_DIET_PLANS, 'readwrite');
      tx.objectStore(STORE_DIET_PLANS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async getDietPlanRules(householdId?: string, userId?: string, dietPlanId?: string): Promise<DietPlanRule[]> {
    const db = await this.getDB();
    const filterFn = (r: DietPlanRule) =>
      (!householdId || r.householdId === householdId) &&
      (!userId || r.userId === userId) &&
      (!dietPlanId || r.dietPlanId === dietPlanId);

    if (!db) {
      return Array.from(this.memoryStore.dietPlanRules.values())
        .filter(filterFn)
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_DIET_PLAN_RULES, 'readonly');
      const req = tx.objectStore(STORE_DIET_PLAN_RULES).getAll();
      req.onsuccess = () => {
        const list: DietPlanRule[] = req.result || [];
        resolve(list.filter(filterFn).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)));
      };
      req.onerror = () => resolve([]);
    });
  }

  async putDietPlanRule(rule: DietPlanRule): Promise<void> {
    const db = await this.getDB();
    if (!db) {
      this.memoryStore.dietPlanRules.set(rule.id, rule);
      return;
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_DIET_PLAN_RULES, 'readwrite');
      tx.objectStore(STORE_DIET_PLAN_RULES).put(rule);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async saveDietPlanRules(rules: DietPlanRule[]): Promise<void> {
    if (rules.length === 0) return;
    const db = await this.getDB();
    if (!db) {
      for (const r of rules) {
        this.memoryStore.dietPlanRules.set(r.id, r);
      }
      return;
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_DIET_PLAN_RULES, 'readwrite');
      const store = tx.objectStore(STORE_DIET_PLAN_RULES);
      for (const r of rules) {
        store.put(r);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async deleteDietPlanRule(id: string): Promise<void> {
    const db = await this.getDB();
    if (!db) {
      this.memoryStore.dietPlanRules.delete(id);
      return;
    }

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_DIET_PLAN_RULES, 'readwrite');
      tx.objectStore(STORE_DIET_PLAN_RULES).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }
}
