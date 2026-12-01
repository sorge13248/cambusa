import { ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AppShellComponent } from './app-shell.component.js';
import { AuthService } from '../core/auth.service.js';
import { SyncService } from '../core/sync.service.js';
import { PwaUpdateService } from '../core/pwa-update.service.js';
import { provideRouter, Router } from '@angular/router';
import { Component, signal } from '@angular/core';

@Component({ standalone: true, template: '' })
class DummyRouteComponent {}

describe('AppShellComponent', () => {
  let component: AppShellComponent;
  let fixture: ComponentFixture<AppShellComponent>;

  const mockAuthService = {
    isAuthenticated: signal(true),
    isAdmin: signal(false),
    currentUser: signal<{ displayName: string; pictureUrl: string | null }>({ displayName: 'Test User', pictureUrl: null }),
    pictureUrl: signal<string | null>(null),
    initials: signal('TU'),
    activeHousehold: signal({ id: 'h1', name: 'Main Home' }),
    activeHouseholdId: signal('h1'),
    households: signal([{ id: 'h1', name: 'Main Home', role: 'owner' }]),
    pendingInvitationsCount: signal(0),
    switchHousehold: vi.fn(),
    logout: vi.fn(),
    login: vi.fn(),
  };

  const mockSyncService = {
    status: signal('online-ok'),
    pendingCount: signal(0),
    isOnline: signal(true),
    lastSyncTime: signal(null),
    lastError: signal(null),
    sync: vi.fn().mockResolvedValue(true),
  };

  const mockPwaUpdateService = {
    updateAvailable: signal(false),
    promptUpdate: vi.fn(),
  };

  beforeEach(async () => {
    mockPwaUpdateService.updateAvailable.set(false);
    await TestBed.configureTestingModule({
      imports: [AppShellComponent],
      providers: [
        provideRouter([
          { path: 'default-route', component: DummyRouteComponent },
          { path: 'enabled-route', component: DummyRouteComponent, data: { showQuickActions: true } },
          { path: 'disabled-route', component: DummyRouteComponent, data: { showQuickActions: false } },
        ]),
        { provide: AuthService, useValue: mockAuthService },
        { provide: SyncService, useValue: mockSyncService },
        { provide: PwaUpdateService, useValue: mockPwaUpdateService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AppShellComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should toggle household menu', () => {
    expect(component.isHouseholdMenuOpen()).toBe(false);
    component.toggleHouseholdMenu();
    expect(component.isHouseholdMenuOpen()).toBe(true);
    component.closeHouseholdMenu();
    expect(component.isHouseholdMenuOpen()).toBe(false);
  });

  it('should close household menu on click outside', () => {
    component.toggleHouseholdMenu();
    expect(component.isHouseholdMenuOpen()).toBe(true);

    const outsideElement = document.createElement('div');
    document.body.appendChild(outsideElement);
    const clickEvent = new MouseEvent('click', { bubbles: true });
    Object.defineProperty(clickEvent, 'target', { value: outsideElement });

    component.onDocumentClick(clickEvent);
    expect(component.isHouseholdMenuOpen()).toBe(false);
    document.body.removeChild(outsideElement);
  });

  it('should close household menu on escape key', () => {
    component.toggleHouseholdMenu();
    expect(component.isHouseholdMenuOpen()).toBe(true);

    component.onEscape();
    expect(component.isHouseholdMenuOpen()).toBe(false);
  });

  it('should toggle mobile navigation menu', () => {
    expect(component.isMobileMenuOpen()).toBe(false);
    component.toggleMobileMenu();
    expect(component.isMobileMenuOpen()).toBe(true);
    component.closeMobileMenu();
    expect(component.isMobileMenuOpen()).toBe(false);
  });

  it('should close mobile menu on escape key', () => {
    component.toggleMobileMenu();
    expect(component.isMobileMenuOpen()).toBe(true);

    component.onEscape();
    expect(component.isMobileMenuOpen()).toBe(false);
  });

  it('should select household and trigger sync', () => {
    component.selectHousehold('h2');
    expect(mockAuthService.switchHousehold).toHaveBeenCalledWith('h2');
    expect(mockSyncService.sync).toHaveBeenCalled();
  });

  it('should render avatar img when pictureUrl is provided', () => {
    mockAuthService.currentUser.set({ displayName: 'Avatar User', pictureUrl: 'https://avatar.test/pic.png' });
    fixture.detectChanges();

    const img = fixture.nativeElement.querySelector('.user-avatar-icon img');
    expect(img).toBeTruthy();
    expect(img.getAttribute('src')).toBe('https://avatar.test/pic.png');
  });

  it('should not display update button when no update is available', () => {
    mockPwaUpdateService.updateAvailable.set(false);
    fixture.detectChanges();
    const btn = fixture.nativeElement.querySelector('.update-pill-btn');
    expect(btn).toBeNull();
  });

  it('should display update button and call promptUpdate on click when update is available', () => {
    mockPwaUpdateService.updateAvailable.set(true);
    fixture.detectChanges();
    const btn = fixture.nativeElement.querySelector('.update-pill-btn') as HTMLButtonElement | null;
    expect(btn).toBeTruthy();
    expect(btn?.textContent).toContain('Update Available');

    btn?.click();
    expect(mockPwaUpdateService.promptUpdate).toHaveBeenCalled();
  });

  it('should hide quick actions footer by default and show it only when route data.showQuickActions is true', async () => {
    const router = TestBed.inject(Router);
    expect(component.showQuickActions()).toBe(false);
    expect(fixture.nativeElement.querySelector('app-quick-actions-footer')).toBeNull();

    await router.navigateByUrl('/default-route');
    fixture.detectChanges();
    expect(component.showQuickActions()).toBe(false);
    expect(fixture.nativeElement.querySelector('app-quick-actions-footer')).toBeNull();

    await router.navigateByUrl('/enabled-route');
    fixture.detectChanges();
    expect(component.showQuickActions()).toBe(true);
    expect(fixture.nativeElement.querySelector('app-quick-actions-footer')).toBeTruthy();

    await router.navigateByUrl('/disabled-route');
    fixture.detectChanges();
    expect(component.showQuickActions()).toBe(false);
    expect(fixture.nativeElement.querySelector('app-quick-actions-footer')).toBeNull();
  });
});
