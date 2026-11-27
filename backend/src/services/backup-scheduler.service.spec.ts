import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackupSchedulerService } from './backup-scheduler.service.js';
import type { BackupService } from './backup.service.js';

describe('BackupSchedulerService', () => {
  let originalEnv: NodeJS.ProcessEnv;
  let isBackupRunningMock: ReturnType<typeof vi.fn>;
  let runBackupMock: ReturnType<typeof vi.fn>;
  let mockBackupService: BackupService;
  let scheduler: BackupSchedulerService;

  beforeEach(() => {
    originalEnv = { ...process.env };
    isBackupRunningMock = vi.fn().mockReturnValue(false);
    runBackupMock = vi.fn().mockResolvedValue({});
    mockBackupService = {
      isBackupRunning: isBackupRunningMock,
      runBackup: runBackupMock,
    } as unknown as BackupService;
    scheduler = new BackupSchedulerService(mockBackupService);
  });

  afterEach(() => {
    scheduler.onModuleDestroy();
    process.env = originalEnv;
  });

  it('does not schedule cron job when BACKUP_ENABLED is not true', () => {
    process.env.BACKUP_ENABLED = 'false';
    scheduler.onModuleInit();
    expect(scheduler.isScheduled()).toBe(false);
  });

  it('schedules cron job when BACKUP_ENABLED is true and cron expression is valid', () => {
    process.env.BACKUP_ENABLED = 'true';
    process.env.BACKUP_CRON = '0 3 * * *';
    process.env.BACKUP_TZ = 'UTC';
    scheduler.onModuleInit();
    expect(scheduler.isScheduled()).toBe(true);
  });

  it('does not crash on invalid cron expression', () => {
    process.env.BACKUP_ENABLED = 'true';
    process.env.BACKUP_CRON = 'not-a-cron';
    scheduler.onModuleInit();
    expect(scheduler.isScheduled()).toBe(false);
  });

  it('skips tick if a backup is already running', async () => {
    isBackupRunningMock.mockReturnValue(true);
    await scheduler.handleTick();
    expect(runBackupMock).not.toHaveBeenCalled();
  });
});
