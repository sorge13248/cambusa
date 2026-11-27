import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { CronJob } from 'cron';
import { BackupService } from './backup.service.js';

@Injectable()
export class BackupSchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BackupSchedulerService.name);
  private job: CronJob | null = null;

  constructor(private readonly backupService: BackupService) {}

  onModuleInit(): void {
    const enabled = process.env.BACKUP_ENABLED === 'true';
    const cronExpression = process.env.BACKUP_CRON?.trim() || '0 3 * * *';
    const timeZone = process.env.BACKUP_TZ?.trim() || 'UTC';

    if (!enabled) {
      this.logger.log('Automated backups are disabled (set BACKUP_ENABLED=true to enable).');
      return;
    }

    try {
      this.job = CronJob.from({
        cronTime: cronExpression,
        timeZone,
        start: true,
        onTick: () => {
          void this.handleTick();
        },
      });

      const nextRun = this.job.nextDate().toISO();
      this.logger.log(
        `Automated backup scheduled with cron="${cronExpression}" (tz=${timeZone}). Next run: ${nextRun}`,
      );
    } catch (err) {
      this.logger.error(
        `Invalid BACKUP_CRON expression "${cronExpression}" or timezone "${timeZone}": ${(err as Error).message}`,
      );
    }
  }

  onModuleDestroy(): void {
    if (this.job) {
      void this.job.stop();
      this.job = null;
    }
  }

  async handleTick(): Promise<void> {
    if (this.backupService.isBackupRunning()) {
      this.logger.warn('Skipping scheduled backup tick because a backup is already running.');
      return;
    }

    try {
      await this.backupService.runBackup('cron');
    } catch (err) {
      this.logger.error(`Scheduled backup failed: ${(err as Error).message}`, (err as Error).stack);
    }
  }

  isScheduled(): boolean {
    return this.job !== null;
  }
}
