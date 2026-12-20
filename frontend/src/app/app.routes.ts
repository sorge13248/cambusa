import { Routes } from '@angular/router';
import { adminGuard, authGuard, guestGuard } from './core/auth.guard.js';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'home'
  },
  {
    path: 'login',
    title: 'Sign In',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/auth/login.component.js').then((m) => m.LoginComponent)
  },
  {
    path: 'auth/callback',
    title: 'Authenticating',
    loadComponent: () => import('./features/auth/callback.component.js').then((m) => m.CallbackComponent)
  },
  {
    path: 'home',
    title: 'Dashboard',
    canActivate: [authGuard],
    data: { showQuickActions: true },
    loadComponent: () => import('./features/home/home.component.js').then((m) => m.HomeComponent)
  },
  {
    path: 'pantry',
    title: 'Pantry',
    canActivate: [authGuard],
    data: { showQuickActions: true },
    loadComponent: () => import('./features/pantry/pantry.component.js').then((m) => m.PantryComponent)
  },
  {
    path: 'planner',
    title: 'Planner',
    canActivate: [authGuard],
    data: { showQuickActions: true },
    loadComponent: () => import('./features/planner/planner.component.js').then((m) => m.PlannerComponent)
  },
  {
    path: 'shopping',
    title: 'Shopping List',
    canActivate: [authGuard],
    data: { showQuickActions: true },
    loadComponent: () => import('./features/shopping/shopping.component.js').then((m) => m.ShoppingComponent)
  },
  {
    path: 'products',
    title: 'Products Catalog',
    canActivate: [authGuard],
    data: { showQuickActions: true },
    loadComponent: () => import('./features/products/products.component.js').then((m) => m.ProductsComponent)
  },
  {
    path: 'products/:id',
    title: 'Product Details',
    canActivate: [authGuard],
    data: { showQuickActions: true },
    loadComponent: () => import('./features/products/product-detail-page/product-detail-page.component.js').then((m) => m.ProductDetailPageComponent)
  },
  {
    path: 'stores',
    redirectTo: 'profile'
  },
  {
    path: 'households',
    title: 'Households',
    canActivate: [authGuard],
    loadComponent: () => import('./features/households/households.component.js').then((m) => m.HouseholdsComponent)
  },
  {
    path: 'profile',
    title: 'Profile & Settings',
    canActivate: [authGuard],
    loadComponent: () => import('./features/profile/profile.component.js').then((m) => m.ProfileComponent)
  },
  {
    path: 'admin',
    title: 'System Admin',
    canActivate: [adminGuard],
    loadComponent: () => import('./features/admin/admin.component.js').then((m) => m.AdminComponent)
  },
  {
    path: '**',
    redirectTo: 'home'
  }
];
