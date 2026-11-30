import { CommonModule } from '@angular/common';
import { Component, signal } from '@angular/core';
import { LucideAlertTriangle, LucideCheck, LucideShield } from '@lucide/angular';
import { TabItem, TabViewComponent } from '../../shared/components/tab-view/tab-view.component.js';
import { AdminBackupsTabComponent } from './components/admin-backups-tab/admin-backups-tab.component.js';
import { AdminUsersTabComponent } from './components/admin-users-tab/admin-users-tab.component.js';

export type AdminTab = 'users' | 'backups';

@Component({
  selector: 'app-admin',
  standalone: true,
  imports: [
    CommonModule,
    TabViewComponent,
    AdminUsersTabComponent,
    AdminBackupsTabComponent,
    LucideAlertTriangle,
    LucideCheck,
    LucideShield,
  ],
  templateUrl: './admin.component.html',
  styleUrl: './admin.component.scss',
})
export class AdminComponent {
  readonly activeTab = signal<AdminTab>('users');
  readonly adminTabs: TabItem<AdminTab>[] = [
    { id: 'users', label: 'Users', lucideIcon: 'users' },
    { id: 'backups', label: 'Backups & Restore', lucideIcon: 'database' },
  ];

  readonly isRestarting = signal<boolean>(false);
  readonly toast = signal<{ type: 'success' | 'error'; message: string } | null>(null);

  showToast(event: { type: 'success' | 'error'; message: string }): void {
    this.toast.set(event);
    setTimeout(() => {
      if (this.toast()?.message === event.message) {
        this.toast.set(null);
      }
    }, 5000);
  }

  onRestoreStarted(): void {
    this.isRestarting.set(true);
    this.showToast({ type: 'success', message: 'Restore complete. Waiting for backend restart...' });
    void this.waitForBackendRestartAndReload();
  }

  private async waitForBackendRestartAndReload(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    for (let attempt = 0; attempt < 30; attempt++) {
      try {
        const res = await fetch(`/api/maintenance/status?_t=${Date.now()}`, {
          cache: 'no-store',
          credentials: 'include',
        });
        if (res.ok) {
          const data = (await res.json()) as { maintenance?: boolean };
          if (!data.maintenance) {
            window.location.reload();
            return;
          }
        }
      } catch {
        // Backend is restarting
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    this.isRestarting.set(false);
    this.showToast({ type: 'success', message: 'Restore finished. Please refresh the page.' });
  }
}
