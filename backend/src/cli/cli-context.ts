import { DataSource } from 'typeorm';
import {
  Aisle,
  ApiKey,
  DietPlan,
  DietPlanRule,
  FoodType,
  Household,
  HouseholdInvitation,
  HouseholdMember,
  Location,
  MealPlanEntry,
  Product,
  ProductCustomField,
  ProductGroup,
  ProductPicture,
  ProductRating,
  ProductStore,
  QuantityUnit,
  SavedFilter,
  ShoppingList,
  ShoppingListItem,
  StockHistory,
  StockItem,
  Store,
  SyncTombstone,
  User,
  UserSettings,
} from '../entities/index.js';
import { resolveDatabasePath } from '../load-env.js';

export const CLI_ENTITIES = [
  User,
  Household,
  HouseholdMember,
  HouseholdInvitation,
  QuantityUnit,
  ProductGroup,
  FoodType,
  DietPlan,
  DietPlanRule,
  Location,
  Store,
  Aisle,
  Product,
  ProductCustomField,
  ProductPicture,
  ProductRating,
  ProductStore,
  StockHistory,
  StockItem,
  ShoppingList,
  ShoppingListItem,
  SavedFilter,
  MealPlanEntry,
  SyncTombstone,
  ApiKey,
  UserSettings,
];

export async function createCliDataSource(dbPath = resolveDatabasePath()): Promise<DataSource> {
  const dataSource = new DataSource({
    type: 'better-sqlite3',
    database: dbPath,
    entities: CLI_ENTITIES,
    synchronize: process.env.DB_SYNCHRONIZE !== 'false',
    logging: process.env.DB_LOGGING === 'true',
    prepareDatabase: (db: { pragma: (sql: string) => unknown }) => {
      db.pragma('journal_mode = WAL');
      db.pragma('synchronous = NORMAL');
      db.pragma('foreign_keys = ON');
    },
  });

  await dataSource.initialize();
  return dataSource;
}
