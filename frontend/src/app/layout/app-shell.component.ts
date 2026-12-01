import { CommonModule } from '@angular/common';
import { Component, DestroyRef, ElementRef, HostListener, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRouteSnapshot, NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import {
  LucideBoxes,
  LucideCalendarDays,
  LucideCheck,
  LucideHouse,
  LucideLayoutDashboard,
  LucideLogOut,
  LucideSettings,
  LucideShield,
  LucideShoppingCart,
  LucideTag,
  LucideX,
} from '@lucide/angular';
import { AuthService } from '../core/auth.service.js';
import { SyncService } from '../core/sync.service.js';
import { PwaUpdateService } from '../core/pwa-update.service.js';
import { BackNavigationService } from '../core/back-navigation.service.js';
import { SyncIndicatorComponent } from '../shared/components/sync-indicator/sync-indicator.component.js';
import { UndoToastComponent } from '../shared/components/undo-toast/undo-toast.component.js';
import { QuickActionsFooterComponent } from '../shared/components/quick-actions-footer/quick-actions-footer.component.js';

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [
    CommonModule,
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    SyncIndicatorComponent,
    UndoToastComponent,
    QuickActionsFooterComponent,
    LucideBoxes,
    LucideCalendarDays,
    LucideCheck,
    LucideHouse,
    LucideLayoutDashboard,
    LucideLogOut,
    LucideSettings,
    LucideShield,
    LucideShoppingCart,
    LucideTag,
    LucideX,
  ],
  templateUrl: './app-shell.component.html',
  styleUrl: './app-shell.component.scss',
})
export class AppShellComponent implements OnInit {
  private readonly elementRef = inject(ElementRef);
  readonly auth = inject(AuthService);
  readonly sync = inject(SyncService);
  readonly router = inject(Router);
  readonly pwaUpdate = inject(PwaUpdateService);
  private readonly backNav = inject(BackNavigationService);
  private readonly destroyRef = inject(DestroyRef);

  readonly isHouseholdMenuOpen = signal<boolean>(false);
  readonly isMobileMenuOpen = signal<boolean>(false);
  readonly showQuickActions = signal<boolean>(false);

  ngOnInit(): void {
    this.backNav.init();
    this.updateQuickActionsVisibility();
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        this.updateQuickActionsVisibility();
      });
  }

  private updateQuickActionsVisibility(): void {
    let route: ActivatedRouteSnapshot | null = this.router.routerState.snapshot.root;
    while (route?.firstChild) {
      route = route.firstChild;
    }
    this.showQuickActions.set(route?.data?.['showQuickActions'] === true);
  }

  toggleHouseholdMenu(event?: Event) {
    event?.stopPropagation();
    this.isHouseholdMenuOpen.update((v) => !v);
  }

  closeHouseholdMenu() {
    this.isHouseholdMenuOpen.set(false);
  }

  toggleMobileMenu(event?: Event) {
    event?.stopPropagation();
    this.isMobileMenuOpen.update((v) => !v);
  }

  closeMobileMenu() {
    this.isMobileMenuOpen.set(false);
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent) {
    if (this.isHouseholdMenuOpen()) {
      const container = this.elementRef.nativeElement.querySelector('.household-dropdown-container');
      if (container && !container.contains(event.target as Node)) {
        this.closeHouseholdMenu();
      }
    }

    if (this.isMobileMenuOpen()) {
      const drawer = this.elementRef.nativeElement.querySelector('.mobile-drawer');
      const hamburger = this.elementRef.nativeElement.querySelector('.hamburger-btn');
      const target = event.target as Node;
      if (drawer && !drawer.contains(target) && hamburger && !hamburger.contains(target)) {
        this.closeMobileMenu();
      }
    }
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    this.closeHouseholdMenu();
    this.closeMobileMenu();
  }

  selectHousehold(id: string) {
    this.auth.switchHousehold(id);
    this.closeHouseholdMenu();
    this.sync.sync();
  }
}
