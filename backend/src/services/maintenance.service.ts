import { Injectable } from '@nestjs/common';

export interface MaintenanceStatus {
  maintenance: boolean;
  startedAt: string | null;
  reason: string | null;
  retryAfterSeconds: number;
}

const DEFAULT_RETRY_AFTER_SECONDS = 5;

@Injectable()
export class MaintenanceService {
  private active = false;
  private startedAt: string | null = null;
  private reason: string | null = null;

  isActive(): boolean {
    return this.active;
  }

  enable(reason = 'Scheduled backup in progress'): void {
    this.active = true;
    this.startedAt = new Date().toISOString();
    this.reason = reason;
  }

  disable(): void {
    this.active = false;
    this.startedAt = null;
    this.reason = null;
  }

  getStatus(): MaintenanceStatus {
    return {
      maintenance: this.active,
      startedAt: this.startedAt,
      reason: this.reason,
      retryAfterSeconds: DEFAULT_RETRY_AFTER_SECONDS,
    };
  }
}
