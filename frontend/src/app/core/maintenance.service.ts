import { Injectable, OnDestroy, signal } from '@angular/core';

export interface MaintenanceStatusResponse {
  maintenance: boolean;
  startedAt: string | null;
  reason: string | null;
  retryAfterSeconds: number;
}

@Injectable({ providedIn: 'root' })
export class MaintenanceService implements OnDestroy {
  readonly isMaintenance = signal<boolean>(false);
  readonly retryAfterSeconds = signal<number>(5);
  readonly countdownSeconds = signal<number>(5);
  readonly reason = signal<string | null>(null);
  readonly isChecking = signal<boolean>(false);

  private pollTimer: ReturnType<typeof setInterval> | null = null;

  enterMaintenance(retryAfter = 5, reason?: string | null): void {
    const intervalSec = Math.max(2, Math.round(retryAfter || 5));
    this.retryAfterSeconds.set(intervalSec);
    if (reason) {
      this.reason.set(reason);
    }
    this.isMaintenance.set(true);
    this.startPolling(intervalSec);
  }

  exitMaintenance(): void {
    this.stopPolling();
    this.isMaintenance.set(false);
    this.reason.set(null);
  }

  async checkStatus(): Promise<boolean> {
    if (this.isChecking() || typeof fetch === 'undefined') {
      return this.isMaintenance();
    }

    this.isChecking.set(true);
    try {
      const response = await fetch(`/api/maintenance/status?_t=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
        credentials: 'include',
      });

      if (!response.ok) {
        return this.isMaintenance();
      }

      const data = (await response.json()) as MaintenanceStatusResponse;
      if (data.maintenance) {
        this.enterMaintenance(data.retryAfterSeconds, data.reason);
        return true;
      }

      if (this.isMaintenance()) {
        this.exitMaintenance();
      }
      return false;
    } catch {
      // Network/offline errors must not trigger maintenance mode in an offline-first PWA
      return this.isMaintenance();
    } finally {
      this.isChecking.set(false);
      if (this.isMaintenance()) {
        this.countdownSeconds.set(this.retryAfterSeconds());
      }
    }
  }

  private startPolling(intervalSec: number): void {
    if (this.pollTimer !== null || typeof window === 'undefined') {
      return;
    }

    this.countdownSeconds.set(intervalSec);
    this.pollTimer = setInterval(() => {
      if (this.isChecking()) {
        return;
      }
      const next = this.countdownSeconds() - 1;
      if (next <= 0) {
        this.countdownSeconds.set(this.retryAfterSeconds());
        void this.checkStatus();
      } else {
        this.countdownSeconds.set(next);
      }
    }, 1000);
  }

  private stopPolling(): void {
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  ngOnDestroy(): void {
    this.stopPolling();
  }
}
