import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataSource } from 'typeorm';
import { BackupService } from './backup.service.js';
import { MaintenanceService } from './maintenance.service.js';

describe('BackupService', () => {
  let tempRoot: string;
  let dbPath: string;
  let uploadsDir: string;
  let maintenanceService: MaintenanceService;
  let originalEnv: NodeJS.ProcessEnv;

  beforeEach(() => {
    originalEnv = { ...process.env };
    tempRoot = mkdtempSync(join(tmpdir(), 'cambusa-backup-test-'));
    dbPath = join(tempRoot, 'cambusa.sqlite');
    uploadsDir = join(tempRoot, 'uploads');

    writeFileSync(dbPath, 'SQLite format 3\0dummy-content');
    mkdirSync(join(uploadsDir, 'products'), { recursive: true });
    writeFileSync(join(uploadsDir, 'products', 'photo.webp'), 'webp-bytes');

    process.env.DB_PATH = dbPath;
    process.env.UPLOADS_DIR = uploadsDir;
    process.env.BACKUP_GRACE_MS = '0';
    delete process.env.BACKUP_DIR;
    delete process.env.BACKUP_RETENTION_COUNT;

    maintenanceService = new MaintenanceService();
  });

  afterEach(() => {
    process.env = originalEnv;
    rmSync(tempRoot, { recursive: true, force: true });
  });

  it('enables maintenance mode during backup, writes zip to DB directory, and disables maintenance afterward', async () => {
    let maintenanceActiveDuringQuery = false;
    const mockDataSource = {
      isInitialized: true,
      query: vi.fn().mockImplementation(() => {
        maintenanceActiveDuringQuery = maintenanceService.isActive();
        return Promise.resolve();
      }),
      driver: {
        databaseConnection: {
          backup: vi.fn().mockImplementation((dest: string) => {
            writeFileSync(dest, 'SQLite format 3\0snapshot');
            return Promise.resolve();
          }),
        },
      },
    } as unknown as DataSource;

    const service = new BackupService(maintenanceService, mockDataSource);
    const result = await service.runBackup('manual');

    expect(maintenanceActiveDuringQuery).toBe(true);
    expect(maintenanceService.isActive()).toBe(false);
    expect(service.isBackupRunning()).toBe(false);
    expect(result.filePath.startsWith(tempRoot)).toBe(true);
    expect(result.fileName).toMatch(/^cambusa-backup-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.zip$/);
    expect(existsSync(result.filePath)).toBe(true);
    expect(result.sizeBytes).toBeGreaterThan(0);
    expect(result.uploadsIncluded).toBe(true);
  });

  it('disables maintenance mode even if backup fails', async () => {
    process.env.DB_PATH = join(tempRoot, 'missing.sqlite');
    const mockDataSource = { isInitialized: false } as unknown as DataSource;
    const service = new BackupService(maintenanceService, mockDataSource);

    await expect(service.runBackup('cron')).rejects.toThrow(/Database file not found/);
    expect(maintenanceService.isActive()).toBe(false);
    expect(service.isBackupRunning()).toBe(false);
  });

  it('prunes older backup files according to retention count', () => {
    const mockDataSource = { isInitialized: false } as unknown as DataSource;
    const service = new BackupService(maintenanceService, mockDataSource);

    const names = [
      'cambusa-backup-2026-01-01_03-00-00.zip',
      'cambusa-backup-2026-01-02_03-00-00.zip',
      'cambusa-backup-2026-01-03_03-00-00.zip',
    ];
    for (const name of names) {
      writeFileSync(join(tempRoot, name), 'zip');
    }

    const pruned = service.pruneOldBackups(tempRoot, 2);
    expect(pruned).toEqual(['cambusa-backup-2026-01-01_03-00-00.zip']);
    const remaining = readdirSync(tempRoot).filter((f) => f.endsWith('.zip')).sort();
    expect(remaining).toEqual([
      'cambusa-backup-2026-01-02_03-00-00.zip',
      'cambusa-backup-2026-01-03_03-00-00.zip',
    ]);
  });
});
