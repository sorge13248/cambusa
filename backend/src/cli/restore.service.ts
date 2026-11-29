import Database from 'better-sqlite3';
import {
  copyFileSync,
  cpSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  closeSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { DataSource } from 'typeorm';
import yauzl from 'yauzl';
import { resolveDatabasePath, resolveUploadsDir } from '../load-env.js';
import { BackupService } from '../services/backup.service.js';
import {
  MaintenanceService,
  removeMaintenanceLockFile,
  rotateSyncEpoch,
  writeMaintenanceLockFile,
  writeRestoreCompletedMarker,
} from '../services/maintenance.service.js';

export interface RestoreOptions {
  safetyBackup?: boolean;
  dbPath?: string;
  uploadsDir?: string;
  graceMs?: number;
}

export interface RestoreResult {
  restoredDbPath: string;
  restoredUploadsDir: string | null;
  uploadsRestored: boolean;
  safetyBackupPath: string | null;
  archiveMetadata: BackupMetadata | null;
}

export interface BackupMetadata {
  app?: string;
  appVersion?: string;
  trigger?: string;
  createdAt?: string;
  databaseFile?: string;
  uploadsIncluded?: boolean;
}

const SQLITE_MAGIC_HEADER = 'SQLite format 3\0';
const DEFAULT_GRACE_PERIOD_MS = 500;

export class RestoreService {
  async restore(zipPathInput: string, options: RestoreOptions = {}): Promise<RestoreResult> {
    const zipPath = isAbsolute(zipPathInput) ? zipPathInput : resolve(process.cwd(), zipPathInput);
    if (!existsSync(zipPath) || !statSync(zipPath).isFile()) {
      throw new Error(`Backup archive not found: ${zipPath}`);
    }

    const dbPath = options.dbPath ?? resolveDatabasePath();
    if (dbPath === ':memory:' || dbPath.startsWith('file::memory:')) {
      throw new Error('Cannot restore into an in-memory SQLite database');
    }

    const uploadsDir = options.uploadsDir ?? resolveUploadsDir();
    const graceMs = options.graceMs ?? Number(process.env.BACKUP_GRACE_MS ?? DEFAULT_GRACE_PERIOD_MS);
    const extractDir = mkdtempSync(join(tmpdir(), 'cambusa-restore-'));

    writeMaintenanceLockFile('Database restore in progress', dbPath);

    try {
      if (graceMs > 0) {
        await new Promise((res) => setTimeout(res, graceMs));
      }

      await this.extractArchive(zipPath, extractDir);

      const metadata = this.readMetadata(extractDir);
      if (metadata?.app && metadata.app !== 'cambusa') {
        throw new Error(`Invalid backup archive: expected app "cambusa", found "${metadata.app}"`);
      }

      const extractedDbPath = this.locateDatabaseFile(extractDir, metadata?.databaseFile);
      this.validateSqliteFile(extractedDbPath);

      mkdirSync(dirname(dbPath), { recursive: true });

      let safetyBackupPath: string | null = null;
      if (options.safetyBackup !== false && existsSync(dbPath)) {
        safetyBackupPath = await this.createPreRestoreBackup(dbPath, uploadsDir, options.dbPath !== undefined);
      }

      this.removeSqliteSidecars(dbPath);

      const tempTargetDbPath = join(dirname(dbPath), `.${basename(dbPath)}.restore.tmp`);
      copyFileSync(extractedDbPath, tempTargetDbPath);
      renameSync(tempTargetDbPath, dbPath);

      const extractedUploadsDir = join(extractDir, 'uploads');
      let uploadsRestored = false;
      if (existsSync(extractedUploadsDir) && statSync(extractedUploadsDir).isDirectory()) {
        rmSync(uploadsDir, { recursive: true, force: true });
        mkdirSync(dirname(uploadsDir), { recursive: true });
        cpSync(extractedUploadsDir, uploadsDir, { recursive: true });
        uploadsRestored = true;
      }

      rotateSyncEpoch(dbPath);
      writeRestoreCompletedMarker(Date.now(), dbPath);

      return {
        restoredDbPath: dbPath,
        restoredUploadsDir: uploadsRestored ? uploadsDir : null,
        uploadsRestored,
        safetyBackupPath,
        archiveMetadata: metadata,
      };
    } finally {
      removeMaintenanceLockFile(dbPath);
      if (existsSync(extractDir)) {
        rmSync(extractDir, { recursive: true, force: true });
      }
    }
  }

  private async extractArchive(zipPath: string, extractDir: string): Promise<void> {
    const resolvedExtractRoot = resolve(extractDir);

    await new Promise<void>((resolvePromise, rejectPromise) => {
      yauzl.open(zipPath, { lazyEntries: true }, (openErr, zipfile) => {
        if (openErr || !zipfile) {
          rejectPromise(openErr ?? new Error('Failed to open ZIP archive'));
          return;
        }

        let settled = false;
        const fail = (err: Error) => {
          if (settled) {
            return;
          }
          settled = true;
          try {
            zipfile.close();
          } catch {
            // Ignore close errors during failure cleanup
          }
          rejectPromise(err);
        };

        zipfile.on('error', (err) => fail(err));
        zipfile.on('end', () => {
          if (!settled) {
            settled = true;
            resolvePromise();
          }
        });

        zipfile.on('entry', (entry) => {
          const entryName = entry.fileName.replace(/\\/g, '/');
          if (entryName.startsWith('/') || entryName.split('/').includes('..')) {
            fail(new Error(`Unsafe path in backup archive: ${entry.fileName}`));
            return;
          }

          const targetPath = resolve(resolvedExtractRoot, entryName);
          if (targetPath !== resolvedExtractRoot && !targetPath.startsWith(resolvedExtractRoot + sep)) {
            fail(new Error(`Unsafe path in backup archive: ${entry.fileName}`));
            return;
          }

          if (entryName.endsWith('/')) {
            mkdirSync(targetPath, { recursive: true });
            zipfile.readEntry();
            return;
          }

          mkdirSync(dirname(targetPath), { recursive: true });
          zipfile.openReadStream(entry, (streamErr, readStream) => {
            if (streamErr || !readStream) {
              fail(streamErr ?? new Error(`Failed to read archive entry: ${entry.fileName}`));
              return;
            }

            const writeStream = createWriteStream(targetPath);
            pipeline(readStream, writeStream)
              .then(() => {
                zipfile.readEntry();
              })
              .catch((pipeErr) => {
                fail(pipeErr as Error);
              });
          });
        });

        zipfile.readEntry();
      });
    });
  }

  private readMetadata(extractDir: string): BackupMetadata | null {
    const metadataPath = join(extractDir, 'metadata.json');
    if (!existsSync(metadataPath)) {
      return null;
    }
    const raw = readFileSync(metadataPath, 'utf-8');
    return JSON.parse(raw) as BackupMetadata;
  }

  private locateDatabaseFile(extractDir: string, declaredName?: string): string {
    if (declaredName) {
      const candidate = resolve(extractDir, declaredName);
      if (!candidate.startsWith(resolve(extractDir) + sep)) {
        throw new Error(`Invalid database filename in metadata.json: ${declaredName}`);
      }
      if (existsSync(candidate) && statSync(candidate).isFile()) {
        return candidate;
      }
      throw new Error(`Declared database file "${declaredName}" not found in backup archive`);
    }

    const rootSqliteFiles = readdirSync(extractDir).filter(
      (name) => name.endsWith('.sqlite') || name.endsWith('.db'),
    );
    if (rootSqliteFiles.length === 0) {
      throw new Error('No SQLite database file found in backup archive');
    }
    const preferred = rootSqliteFiles.find((name) => name === 'cambusa.sqlite') ?? rootSqliteFiles[0];
    return join(extractDir, preferred);
  }

  private validateSqliteFile(filePath: string): void {
    const fd = openSync(filePath, 'r');
    try {
      const headerBuffer = Buffer.alloc(16);
      const bytesRead = readSync(fd, headerBuffer, 0, 16, 0);
      if (bytesRead < 16 || headerBuffer.toString('utf8', 0, 16) !== SQLITE_MAGIC_HEADER) {
        throw new Error('Extracted database file is not a valid SQLite 3 database');
      }
    } finally {
      closeSync(fd);
    }

    const db = new Database(filePath, { readonly: true });
    try {
      const result = db.pragma('integrity_check', { simple: true });
      if (result !== 'ok') {
        throw new Error(`SQLite integrity_check failed: ${String(result)}`);
      }
    } finally {
      db.close();
    }
  }

  private async createPreRestoreBackup(
    dbPath: string,
    uploadsDir: string,
    useDbParentDir: boolean,
  ): Promise<string> {
    const dataSource = new DataSource({
      type: 'better-sqlite3',
      database: dbPath,
      synchronize: false,
    });
    await dataSource.initialize();

    try {
      const backupService = new BackupService(new MaintenanceService(), dataSource);
      const outputDir = useDbParentDir ? dirname(dbPath) : backupService.resolveBackupDir();
      const fileName = `cambusa-backup-${this.formatTimestamp(new Date())}.pre-restore.zip`;
      const outputPath = join(outputDir, fileName);
      const result = await backupService.runBackup('manual', {
        outputPath,
        prune: false,
        dbPath,
        uploadsDir,
      });
      return result.filePath;
    } finally {
      if (dataSource.isInitialized) {
        await dataSource.destroy();
      }
    }
  }

  private removeSqliteSidecars(dbPath: string): void {
    for (const suffix of ['-wal', '-shm']) {
      const sidecar = `${dbPath}${suffix}`;
      if (existsSync(sidecar)) {
        unlinkSync(sidecar);
      }
    }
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
}
