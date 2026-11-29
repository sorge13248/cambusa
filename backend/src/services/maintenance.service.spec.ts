import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MaintenanceService,
  removeMaintenanceLockFile,
  resolveMaintenanceLockPath,
  resolveRestoreCompletedPath,
  writeMaintenanceLockFile,
  writeRestoreCompletedMarker,
} from './maintenance.service.js';

describe('MaintenanceService', () => {
  let tempDir: string;
  let dbPath: string;
  const originalDbPath = process.env.DB_PATH;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'cambusa-maint-test-'));
    dbPath = join(tempDir, 'cambusa.sqlite');
    process.env.DB_PATH = dbPath;
  });

  afterEach(() => {
    process.env.DB_PATH = originalDbPath;
    if (existsSync(tempDir)) {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('activates maintenance mode from cross-process lockfile and clears on removal', () => {
    const service = new MaintenanceService();
    expect(service.isActive()).toBe(false);

    writeMaintenanceLockFile('Database restore in progress', dbPath);
    expect(existsSync(resolveMaintenanceLockPath(dbPath)!)).toBe(true);
    expect(service.isActive()).toBe(true);
    expect(service.getStatus()).toMatchObject({
      maintenance: true,
      reason: 'Database restore in progress',
    });

    removeMaintenanceLockFile(dbPath);
    expect(service.isActive()).toBe(false);
    expect(service.getStatus().maintenance).toBe(false);
  });

  it('triggers restart callback when restore marker is newer than bootTime', () => {
    const service = new MaintenanceService();
    const onRestart = vi.fn();

    // Marker older than bootTime should be ignored
    writeRestoreCompletedMarker(Date.now() - 60_000, dbPath);
    expect(service.checkRestoreCompleted(dbPath, onRestart)).toBe(false);
    expect(onRestart).not.toHaveBeenCalled();

    // Marker newer than bootTime should trigger callback and remove marker
    writeRestoreCompletedMarker(Date.now() + 1_000, dbPath);
    expect(service.checkRestoreCompleted(dbPath, onRestart)).toBe(true);
    expect(onRestart).toHaveBeenCalledTimes(1);
    expect(existsSync(resolveRestoreCompletedPath(dbPath)!)).toBe(false);
  });
});
