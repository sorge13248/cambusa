import { Injectable, Logger } from '@nestjs/common';
import * as archiverPkg from 'archiver';
import {
  copyFileSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { getProjectRootDir, resolveDatabasePath, resolveUploadsDir } from '../load-env.js';
import { MaintenanceService } from './maintenance.service.js';

export interface BackupResult {
  filePath: string;
  fileName: string;
  sizeBytes: number;
  createdAt: string;
  uploadsIncluded: boolean;
  prunedFiles: string[];
}

export interface RunBackupOptions {
  outputPath?: string;
  prune?: boolean;
  dbPath?: string;
  uploadsDir?: string;
}

interface SqliteConnectionLike {
  backup?: (destinationFile: string) => Promise<unknown>;
}

interface ZipArchiveInstance {
  on(event: 'warning' | 'error', listener: (err: Error & { code?: string }) => void): this;
  pipe(destination: NodeJS.WritableStream): this;
  file(source: string, data: { name: string }): this;
  directory(dirpath: string, destpath: string): this;
  append(source: string | Buffer, data: { name: string }): this;
  finalize(): Promise<void>;
}

const BACKUP_PREFIX = 'cambusa-backup-';
const BACKUP_EXTENSION = '.zip';
const DEFAULT_RETENTION_COUNT = 7;
const DEFAULT_GRACE_PERIOD_MS = 500;

@Injectable()
export class BackupService {
  private readonly logger = new Logger(BackupService.name);
  private running = false;

  constructor(
    private readonly maintenanceService: MaintenanceService,
    private readonly dataSource: DataSource,
  ) {}

  isBackupRunning(): boolean {
    return this.running;
  }

  resolveBackupDir(): string {
    const raw = process.env.BACKUP_DIR?.trim();
    if (raw) {
      return isAbsolute(raw) ? raw : resolve(getProjectRootDir(), raw);
    }

    const dbPath = resolveDatabasePath();
    if (dbPath === ':memory:' || dbPath.startsWith('file::memory:')) {
      return getProjectRootDir();
    }
    return dirname(dbPath);
  }

  getRetentionCount(): number {
    const raw = process.env.BACKUP_RETENTION_COUNT?.trim();
    if (!raw) {
      return DEFAULT_RETENTION_COUNT;
    }
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_RETENTION_COUNT;
  }

  async runBackup(trigger: 'cron' | 'manual' = 'cron', options?: RunBackupOptions): Promise<BackupResult> {
    if (this.running) {
      throw new Error('A backup is already in progress');
    }

    this.running = true;
    this.maintenanceService.enable('Scheduled backup in progress');
    this.logger.log(`Maintenance mode enabled; starting ${trigger} backup...`);

    const graceMs = Number(process.env.BACKUP_GRACE_MS ?? DEFAULT_GRACE_PERIOD_MS);
    let tempDir: string | null = null;
    let tmpZipPath: string | null = null;

    try {
      if (graceMs > 0) {
        await new Promise((res) => setTimeout(res, graceMs));
      }

      const now = new Date();
      const timestamp = this.formatTimestamp(now);
      const defaultFileName = `${BACKUP_PREFIX}${timestamp}${BACKUP_EXTENSION}`;

      const customOutput = options?.outputPath?.trim();
      const backupDir = customOutput
        ? dirname(isAbsolute(customOutput) ? customOutput : resolve(process.cwd(), customOutput))
        : this.resolveBackupDir();
      mkdirSync(backupDir, { recursive: true });

      const finalZipPath = customOutput
        ? isAbsolute(customOutput)
          ? customOutput
          : resolve(process.cwd(), customOutput)
        : join(backupDir, defaultFileName);
      const fileName = basename(finalZipPath);
      tmpZipPath = join(backupDir, `.${fileName}.tmp`);

      tempDir = mkdtempSync(join(tmpdir(), 'cambusa-backup-'));
      const dbPath = options?.dbPath ?? resolveDatabasePath();
      const dbSnapshotName =
        dbPath === ':memory:' || dbPath.startsWith('file::memory:') ? 'cambusa.sqlite' : basename(dbPath);
      const tempDbPath = join(tempDir, dbSnapshotName);

      await this.createDatabaseSnapshot(dbPath, tempDbPath);

      const uploadsDir = options?.uploadsDir ?? resolveUploadsDir();
      const uploadsIncluded = existsSync(uploadsDir) && statSync(uploadsDir).isDirectory();

      const metadata = {
        app: 'cambusa',
        appVersion: this.readAppVersion(),
        trigger,
        createdAt: now.toISOString(),
        databaseFile: dbSnapshotName,
        uploadsIncluded,
      };

      await this.writeZipArchive(tmpZipPath, tempDbPath, dbSnapshotName, uploadsDir, uploadsIncluded, metadata);

      renameSync(tmpZipPath, finalZipPath);
      tmpZipPath = null;

      const sizeBytes = statSync(finalZipPath).size;
      const shouldPrune = options?.prune ?? !customOutput;
      const prunedFiles = shouldPrune ? this.pruneOldBackups(backupDir, this.getRetentionCount()) : [];

      this.logger.log(
        `Backup completed: ${finalZipPath} (${sizeBytes} bytes, uploads=${uploadsIncluded}, pruned=${prunedFiles.length})`,
      );

      return {
        filePath: finalZipPath,
        fileName,
        sizeBytes,
        createdAt: now.toISOString(),
        uploadsIncluded,
        prunedFiles,
      };
    } finally {
      if (tmpZipPath && existsSync(tmpZipPath)) {
        try {
          unlinkSync(tmpZipPath);
        } catch {
          // Ignore cleanup errors for partial temp archive
        }
      }
      if (tempDir && existsSync(tempDir)) {
        try {
          rmSync(tempDir, { recursive: true, force: true });
        } catch {
          // Ignore cleanup errors for temp snapshot directory
        }
      }
      this.maintenanceService.disable();
      this.running = false;
      this.logger.log('Maintenance mode disabled; application resumed normal operation.');
    }
  }

  private async createDatabaseSnapshot(dbPath: string, tempDbPath: string): Promise<void> {
    const isMemoryDb = dbPath === ':memory:' || dbPath.startsWith('file::memory:');

    if (!isMemoryDb && this.dataSource?.isInitialized) {
      try {
        await this.dataSource.query('PRAGMA wal_checkpoint(TRUNCATE)');
      } catch (err) {
        this.logger.warn(`WAL checkpoint warning before snapshot: ${(err as Error).message}`);
      }

      const driver = this.dataSource.driver as { databaseConnection?: SqliteConnectionLike };
      if (typeof driver?.databaseConnection?.backup === 'function') {
        await driver.databaseConnection.backup(tempDbPath);
        return;
      }
    }

    if (!isMemoryDb && existsSync(dbPath)) {
      copyFileSync(dbPath, tempDbPath);
      return;
    }

    throw new Error(`Database file not found for backup at: ${dbPath}`);
  }

  private async writeZipArchive(
    zipPath: string,
    dbSnapshotPath: string,
    dbEntryName: string,
    uploadsDir: string,
    uploadsIncluded: boolean,
    metadata: Record<string, unknown>,
  ): Promise<void> {
    await new Promise<void>((resolvePromise, rejectPromise) => {
      const { ZipArchive } = archiverPkg as unknown as {
        ZipArchive: new (options: { zlib: { level: number } }) => ZipArchiveInstance;
      };
      const archive = new ZipArchive({ zlib: { level: 6 } });
      const output = createWriteStream(zipPath);

      output.on('close', () => resolvePromise());
      output.on('error', (err) => rejectPromise(err));
      archive.on('warning', (err) => {
        if (err.code !== 'ENOENT') {
          rejectPromise(err);
        } else {
          this.logger.warn(`Archiver warning: ${err.message}`);
        }
      });
      archive.on('error', (err) => rejectPromise(err));

      archive.pipe(output);
      archive.file(dbSnapshotPath, { name: dbEntryName });

      if (uploadsIncluded) {
        archive.directory(uploadsDir, 'uploads');
      }

      archive.append(JSON.stringify(metadata, null, 2), { name: 'metadata.json' });
      void archive.finalize();
    });
  }

  pruneOldBackups(backupDir: string, retentionCount: number): string[] {
    if (retentionCount <= 0 || !existsSync(backupDir)) {
      return [];
    }

    const candidates = readdirSync(backupDir)
      .filter((name) => name.startsWith(BACKUP_PREFIX) && name.endsWith(BACKUP_EXTENSION))
      .map((name) => {
        const fullPath = join(backupDir, name);
        return {
          name,
          fullPath,
          mtimeMs: statSync(fullPath).mtimeMs,
        };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name));

    const toDelete = candidates.slice(retentionCount);
    const deletedNames: string[] = [];

    for (const file of toDelete) {
      unlinkSync(file.fullPath);
      deletedNames.push(file.name);
    }

    return deletedNames;
  }

  private formatTimestamp(date: Date): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    return [
      date.getUTCFullYear(),
      '-',
      pad(date.getUTCMonth() + 1),
      '-',
      pad(date.getUTCDate()),
      '_',
      pad(date.getUTCHours()),
      '-',
      pad(date.getUTCMinutes()),
      '-',
      pad(date.getUTCSeconds()),
    ].join('');
  }

  private readAppVersion(): string {
    try {
      const pkgPath = resolve(getProjectRootDir(), 'package.json');
      const raw = readFileSync(pkgPath, 'utf-8');
      const parsed = JSON.parse(raw) as { version?: string };
      return parsed.version ?? 'unknown';
    } catch {
      return 'unknown';
    }
  }
}
