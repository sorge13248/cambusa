import './load-env.js';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { resolveDatabasePath } from './load-env.js';
import { AdminGuard } from './common/auth/admin.guard.js';
import { BearerJwtGuard } from './common/auth/bearer-jwt.guard.js';
import { HouseholdMemberGuard } from './common/household/household-member.guard.js';
import { MaintenanceGuard } from './common/maintenance/maintenance.guard.js';
import { AdminController } from './controllers/admin.controller.js';
import { AuthController } from './controllers/auth.controller.js';
import { CatalogsController } from './controllers/catalogs.controller.js';
import { HealthController } from './controllers/health.controller.js';
import { MaintenanceController } from './controllers/maintenance.controller.js';
import { HouseholdsController } from './controllers/households.controller.js';
import { ProductsController } from './controllers/products.controller.js';
import { SavedFiltersController } from './controllers/saved-filters.controller.js';
import { ShoppingListController } from './controllers/shopping-list.controller.js';
import { StockController } from './controllers/stock.controller.js';
import { SyncController } from './controllers/sync.controller.js';
import { ProfileController } from './controllers/profile.controller.js';
import { NextController } from './controllers/next.controller.js';
import { MealieController } from './controllers/mealie.controller.js';
import { PlannerController } from './controllers/planner.controller.js';
import {
  ApiKey,
  DietPlan,
  DietPlanRule,
  FoodType,
  Household,
  HouseholdInvitation,
  HouseholdMember,
  Location,
  MealPlanEntry,
  MealSet,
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
  Aisle,
  SyncTombstone,
  User,
  UserSettings,
} from './entities/index.js';
import { AdminService } from './services/admin.service.js';
import { CatalogsService } from './services/catalogs.service.js';
import { HouseholdsService } from './services/households.service.js';
import { ProductsService } from './services/products.service.js';
import { SavedFiltersService } from './services/saved-filters.service.js';
import { ShoppingListService } from './services/shopping-list.service.js';
import { StockService } from './services/stock.service.js';
import { SyncService } from './services/sync.service.js';
import { UsersService } from './services/users.service.js';
import { ProfileService } from './services/profile.service.js';
import { NextService } from './services/next.service.js';
import { MailService } from './services/mail.service.js';
import { MealieService } from './services/mealie.service.js';
import { PlannerService } from './services/planner.service.js';
import { MaintenanceService } from './services/maintenance.service.js';
import { BackupService } from './services/backup.service.js';
import { BackupSchedulerService } from './services/backup-scheduler.service.js';

const ENTITIES = [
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
  MealSet,
  SyncTombstone,
  ApiKey,
  UserSettings,
];

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'better-sqlite3',
      database: resolveDatabasePath(),
      entities: ENTITIES,
      autoLoadEntities: process.env.DB_AUTO_LOAD_ENTITIES !== 'false',
      synchronize: process.env.DB_SYNCHRONIZE !== 'false',
      logging: process.env.DB_LOGGING === 'true',
      prepareDatabase: (db: any) => {
        db.pragma('journal_mode = WAL');
        db.pragma('synchronous = NORMAL');
        db.pragma('foreign_keys = ON');
      },
    }),
    TypeOrmModule.forFeature(ENTITIES),
  ],
  controllers: [
    HealthController,
    MaintenanceController,
    AuthController,
    HouseholdsController,
    CatalogsController,
    ProductsController,
    StockController,
    ShoppingListController,
    SavedFiltersController,
    SyncController,
    ProfileController,
    NextController,
    MealieController,
    PlannerController,
    AdminController,
  ],
  providers: [
    AdminService,
    UsersService,
    HouseholdsService,
    CatalogsService,
    ProductsService,
    StockService,
    ShoppingListService,
    SavedFiltersService,
    SyncService,
    ProfileService,
    NextService,
    MailService,
    MealieService,
    PlannerService,
    MaintenanceService,
    BackupService,
    BackupSchedulerService,
    AdminGuard,
    BearerJwtGuard,
    HouseholdMemberGuard,
    {
      provide: APP_GUARD,
      useClass: MaintenanceGuard,
    },
  ],
  exports: [
    UsersService,
    HouseholdsService,
    CatalogsService,
    ProductsService,
    StockService,
    ShoppingListService,
    SavedFiltersService,
    SyncService,
    ProfileService,
    NextService,
    MailService,
    MaintenanceService,
    BackupService,
    BearerJwtGuard,
    HouseholdMemberGuard,
  ],
})
export class AppModule {}
