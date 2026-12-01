import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, OnInit, output, signal } from '@angular/core';
import { LucideRefreshCw } from '@lucide/angular';
import { ApiService } from '../../../../core/api.service.js';
import { AuthService } from '../../../../core/auth.service.js';
import { AdminUserDto } from '../../../../core/models.js';

@Component({
  selector: 'app-admin-users-tab',
  standalone: true,
  imports: [CommonModule, LucideRefreshCw],
  templateUrl: './admin-users-tab.component.html',
  styleUrl: './admin-users-tab.component.scss',
})
export class AdminUsersTabComponent implements OnInit {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);

  readonly notify = output<{ type: 'success' | 'error'; message: string }>();

  readonly users = signal<AdminUserDto[]>([]);
  readonly isLoading = signal<boolean>(false);
  readonly pendingUserId = signal<string | null>(null);

  ngOnInit(): void {
    void this.loadUsers();
  }

  async loadUsers(): Promise<void> {
    this.isLoading.set(true);
    try {
      const list = await this.api.getAdminUsers();
      this.users.set(list);
    } catch (err) {
      this.notify.emit({ type: 'error', message: this.extractError(err, 'Failed to load users') });
    } finally {
      this.isLoading.set(false);
    }
  }

  isCurrentUser(user: AdminUserDto): boolean {
    return user.id === this.auth.currentUser()?.id;
  }

  async toggleUserAdmin(user: AdminUserDto): Promise<void> {
    if (this.isCurrentUser(user) && user.isAdmin) {
      this.notify.emit({
        type: 'error',
        message: 'Cannot revoke your own administrator status from the web UI',
      });
      return;
    }

    this.pendingUserId.set(user.id);
    try {
      const updated = await this.api.setAdminUserStatus(user.id, !user.isAdmin);
      this.users.update((list) => list.map((u) => (u.id === updated.id ? updated : u)));
      this.notify.emit({
        type: 'success',
        message: `User "${updated.displayName}" isAdmin set to ${String(updated.isAdmin)}.`,
      });
    } catch (err) {
      this.notify.emit({
        type: 'error',
        message: this.extractError(err, 'Failed to update user admin status'),
      });
    } finally {
      this.pendingUserId.set(null);
    }
  }

  formatDate(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  }

  private extractError(err: unknown, fallback: string): string {
    if (err instanceof HttpErrorResponse) {
      const msg = err.error?.message;
      if (typeof msg === 'string' && msg.trim()) return msg;
      if (Array.isArray(msg) && msg.length > 0) return String(msg[0]);
    }
    if (err instanceof Error && err.message) return err.message;
    return fallback;
  }
}
