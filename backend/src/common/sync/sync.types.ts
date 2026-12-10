import {
  DietPlan,
  DietPlanRule,
  FoodType,
  Location,
  MealPlanEntry,
  MealSet,
  Product,
  ProductCustomField,
  ProductGroup,
  ProductRating,
  QuantityUnit,
  ShoppingList,
  ShoppingListItem,
  StockHistory,
  StockItem,
  Store,
} from '../../entities/index.js';

export interface SyncPayloadDto {
  lastSyncAt: string | null;
  syncEpoch?: string | null;
  changes?: {
    products?: Array<Partial<Product>>;
    productRatings?: Array<Partial<ProductRating>>;
    stock?: Array<Partial<StockItem>>;
    stockHistory?: Array<Partial<StockHistory>>;
    shoppingListItems?: Array<Partial<ShoppingListItem>>;
    shoppingLists?: Array<Partial<ShoppingList>>;
    mealPlanEntries?: Array<Partial<MealPlanEntry>>;
    mealSets?: Array<Partial<MealSet>>;
    dietPlans?: Array<Partial<DietPlan>>;
    dietPlanRules?: Array<Partial<DietPlanRule>>;
    catalogs?: {
      units?: Array<Partial<QuantityUnit>>;
      groups?: Array<Partial<ProductGroup>>;
      locations?: Array<Partial<Location>>;
      stores?: Array<Partial<Store>>;
      customFields?: Array<Partial<ProductCustomField>>;
      foodTypes?: Array<Partial<FoodType>>;
    };
    deletions?: Array<{ entityType: string; entityId: string }>;
    pictureRotations?: Array<{ productId: string; fileName: string; degrees: number }>;
  };
}

export interface SyncResponseDto {
  syncedAt: string;
  syncEpoch?: string;
  fullReset?: boolean;
  serverChanges: {
    products: Product[];
    productRatings?: ProductRating[];
    stock: StockItem[];
    stockHistory?: StockHistory[];
    shoppingListItems: ShoppingListItem[];
    shoppingLists?: ShoppingList[];
    mealPlanEntries?: MealPlanEntry[];
    mealSets?: MealSet[];
    dietPlans?: DietPlan[];
    dietPlanRules?: DietPlanRule[];
    catalogs: {
      units: QuantityUnit[];
      groups: ProductGroup[];
      locations: Location[];
      stores: Store[];
      customFields?: ProductCustomField[];
      foodTypes?: FoodType[];
    };
  };
  tombstones: Array<{ entityType: string; entityId: string; deletedAt: Date }>;
}
