import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { resolveDatabasePath } from '../load-env.js';

export interface MaintenanceStatus {
  maintenance: boolean;
  startedAt: string | null;
  reason: string | null;
  retryAfterSeconds: number;
}

interface MaintenanceLockPayload {
  startedAt: string;
  reason: string;
}

interface RestoreCompletedPayload {
  restoredAt: number;
}

const DEFAULT_RETRY_AFTER_SECONDS = 5;
const MAINTENANCE_LOCK_FILENAME = '.cambusa-maintenance.lock';
const RESTORE_COMPLETED_FILENAME = '.cambusa-restore-completed';
const SYNC_EPOCH_FILENAME = '.cambusa-sync-epoch';
const RESTORE_POLL_INTERVAL_MS = 2000;

export function resolveMaintenanceLockPath(dbPath = resolveDatabasePath()): string | null {
  if (dbPath === ':memory:' || dbPath.startsWith('file::memory:')) {
    return null;
  }
  return join(dirname(dbPath), MAINTENANCE_LOCK_FILENAME);
}

export function resolveRestoreCompletedPath(dbPath = resolveDatabasePath()): string | null {
  if (dbPath === ':memory:' || dbPath.startsWith('file::memory:')) {
    return null;
  }
  return join(dirname(dbPath), RESTORE_COMPLETED_FILENAME);
}

export function writeMaintenanceLockFile(reason: string, dbPath = resolveDatabasePath()): void {
  const lockPath = resolveMaintenanceLockPath(dbPath);
  if (!lockPath) {
    return;
  }
  const payload: MaintenanceLockPayload = {
    startedAt: new Date().toISOString(),
    reason,
  };
  writeFileSync(lockPath, JSON.stringify(payload), 'utf-8');
}

export function removeMaintenanceLockFile(dbPath = resolveDatabasePath()): void {
  const lockPath = resolveMaintenanceLockPath(dbPath);
  if (lockPath && existsSync(lockPath)) {
    unlinkSync(lockPath);
  }
}

export function writeRestoreCompletedMarker(restoredAt = Date.now(), dbPath = resolveDatabasePath()): void {
  const markerPath = resolveRestoreCompletedPath(dbPath);
  if (!markerPath) {
    return;
  }
  const payload: RestoreCompletedPayload = { restoredAt };
  writeFileSync(markerPath, JSON.stringify(payload), 'utf-8');
}

export function resolveSyncEpochPath(dbPath = resolveDatabasePath()): string | null {
  if (dbPath === ':memory:' || dbPath.startsWith('file::memory:')) {
    return null;
  }
  return join(dirname(dbPath), SYNC_EPOCH_FILENAME);
}

export function readSyncEpoch(dbPath = resolveDatabasePath()): string {
  const epochPath = resolveSyncEpochPath(dbPath);
  if (!epochPath) {
    return 'memory-epoch';
  }
  if (existsSync(epochPath)) {
    const existing = readFileSync(epochPath, 'utf-8').trim();
    if (existing) {
      return existing;
    }
  }
  const initial = randomUUID();
  writeFileSync(epochPath, initial, 'utf-8');
  return initial;
}

export function rotateSyncEpoch(dbPath = resolveDatabasePath()): string {
  const nextEpoch = randomUUID();
  const epochPath = resolveSyncEpochPath(dbPath);
  if (epochPath) {
    writeFileSync(epochPath, nextEpoch, 'utf-8');
  }
  return nextEpoch;
}

@Injectable()
export class MaintenanceService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MaintenanceService.name);
  private active = false;
  private startedAt: string | null = null;
  private reason: string | null = null;
  private readonly bootTime = Date.now();
  private restorePollTimer: ReturnType<typeof setInterval> | null = null;
  private restartTriggered = false;

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test' || process.env.VITEST) {
      return;
    }
    if (!resolveRestoreCompletedPath()) {
      return;
    }
    this.restorePollTimer = setInterval(() => {
      this.checkRestoreCompleted();
    }, RESTORE_POLL_INTERVAL_MS);
    this.restorePollTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.restorePollTimer) {
      clearInterval(this.restorePollTimer);
      this.restorePollTimer = null;
    }
  }

  isActive(): boolean {
    return this.active || this.readLockFile() !== null;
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
    if (this.active) {
      return {
        maintenance: true,
        startedAt: this.startedAt,
        reason: this.reason,
        retryAfterSeconds: DEFAULT_RETRY_AFTER_SECONDS,
      };
    }

    const lock = this.readLockFile();
    if (lock) {
      return {
        maintenance: true,
        startedAt: lock.startedAt,
        reason: lock.reason,
        retryAfterSeconds: DEFAULT_RETRY_AFTER_SECONDS,
      };
    }

    return {
      maintenance: false,
      startedAt: null,
      reason: null,
      retryAfterSeconds: DEFAULT_RETRY_AFTER_SECONDS,
    };
  }

  checkRestoreCompleted(
    dbPath = resolveDatabasePath(),
    onRestoreDetected: () => void = () => process.kill(process.pid, 'SIGTERM'),
  ): boolean {
    if (this.restartTriggered) {
      return false;
    }
    const markerPath = resolveRestoreCompletedPath(dbPath);
    if (!markerPath || !existsSync(markerPath)) {
      return false;
    }

    try {
      const raw = readFileSync(markerPath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<RestoreCompletedPayload>;
      if (typeof parsed.restoredAt !== 'number' || parsed.restoredAt <= this.bootTime) {
        return false;
      }

      this.restartTriggered = true;
      unlinkSync(markerPath);
      this.logger.warn('Database restore detected; shutting down cleanly for automatic restart...');
      onRestoreDetected();
      return true;
    } catch {
      return false;
    }
  }

  private readLockFile(): MaintenanceLockPayload | null {
    const lockPath = resolveMaintenanceLockPath();
    if (!lockPath || !existsSync(lockPath)) {
      return null;
    }
    try {
      const raw = readFileSync(lockPath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<MaintenanceLockPayload>;
      return {
        startedAt: typeof parsed.startedAt === 'string' ? parsed.startedAt : new Date().toISOString(),
        reason: typeof parsed.reason === 'string' ? parsed.reason : 'Maintenance in progress',
      };
    } catch {
      return {
        startedAt: new Date().toISOString(),
        reason: 'Maintenance in progress',
      };
    }
  }
}
