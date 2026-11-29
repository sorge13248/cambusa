import * as archiverPkg from 'archiver';
import Database from 'better-sqlite3';
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  resolveMaintenanceLockPath,
  resolveRestoreCompletedPath,
  resolveSyncEpochPath,
} from '../services/maintenance.service.js';
import { RestoreService } from './restore.service.js';

interface ZipArchiveInstance {
  on(event: 'warning' | 'error', listener: (err: Error) => void): this;
  pipe(destination: NodeJS.WritableStream): this;
  file(source: string, data: { name: string }): this;
  append(source: string | Buffer, data: { name: string }): this;
  finalize(): Promise<void>;
}

async function buildZip(zipPath: string, builder: (archive: ZipArchiveInstance) => void): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const { ZipArchive } = archiverPkg as unknown as {
      ZipArchive: new (options: { zlib: { level: number } }) => ZipArchiveInstance;
    };
    const archive = new ZipArchive({ zlib: { level: 6 } });
    const output = createWriteStream(zipPath);
    output.on('close', () => resolve());
    output.on('error', (err) => reject(err));
    archive.on('error', (err) => reject(err));
    archive.pipe(output);
    builder(archive);
    void archive.finalize();
  });
}

describe('RestoreService', () => {
  let tempRoot: string;
  let dbPath: string;
  let uploadsDir: string;
  let restoreService: RestoreService;

  beforeEach(() => {
    tempRoot = mkdtempSync(join(tmpdir(), 'cambusa-restore-test-'));
    dbPath = join(tempRoot, 'cambusa.sqlite');
    uploadsDir = join(tempRoot, 'uploads');
    restoreService = new RestoreService();
  });

  afterEach(() => {
    if (existsSync(tempRoot)) {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('restores database and uploads, cleans WAL/SHM, creates safety backup, and writes restore marker', async () => {
    // 1. Create source backup DB and zip
    const backupSourceDb = join(tempRoot, 'source.sqlite');
    const srcDb = new Database(backupSourceDb);
    srcDb.exec('CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT); INSERT INTO notes (body) VALUES (\'from-backup\');');
    srcDb.close();

    const zipPath = join(tempRoot, 'backup.zip');
    await buildZip(zipPath, (archive) => {
      archive.file(backupSourceDb, { name: 'cambusa.sqlite' });
      archive.append(Buffer.from('image-bytes'), { name: 'uploads/item.webp' });
      archive.append(
        JSON.stringify({
          app: 'cambusa',
          databaseFile: 'cambusa.sqlite',
          uploadsIncluded: true,
        }),
        { name: 'metadata.json' },
      );
    });

    // 2. Create live DB, WAL/SHM sidecars, and different uploads
    const liveDb = new Database(dbPath);
    liveDb.exec('CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT); INSERT INTO notes (body) VALUES (\'live-data\');');
    liveDb.close();
    writeFileSync(`${dbPath}-wal`, 'stale-wal');
    writeFileSync(`${dbPath}-shm`, 'stale-shm');
    mkdirSync(uploadsDir, { recursive: true });
    writeFileSync(join(uploadsDir, 'old.webp'), 'old-bytes');

    // 3. Execute restore
    const result = await restoreService.restore(zipPath, {
      dbPath,
      uploadsDir,
      graceMs: 0,
      safetyBackup: true,
    });

    // 4. Verify restored DB
    const restoredDb = new Database(dbPath, { readonly: true });
    const row = restoredDb.prepare('SELECT body FROM notes').get() as { body: string };
    restoredDb.close();
    expect(row.body).toBe('from-backup');

    // 5. Verify uploads replaced
    expect(existsSync(join(uploadsDir, 'old.webp'))).toBe(false);
    expect(readFileSync(join(uploadsDir, 'item.webp'), 'utf-8')).toBe('image-bytes');

    // 6. Verify sidecars removed, full .pre-restore.zip created, lock cleaned, marker & syncEpoch written
    expect(existsSync(`${dbPath}-wal`)).toBe(false);
    expect(existsSync(`${dbPath}-shm`)).toBe(false);
    expect(result.safetyBackupPath).toBeTruthy();
    expect(result.safetyBackupPath!.endsWith('.pre-restore.zip')).toBe(true);
    expect(existsSync(result.safetyBackupPath!)).toBe(true);
    expect(existsSync(resolveMaintenanceLockPath(dbPath)!)).toBe(false);
    expect(existsSync(resolveRestoreCompletedPath(dbPath)!)).toBe(true);
    expect(existsSync(resolveSyncEpochPath(dbPath)!)).toBe(true);
    expect(readdirSync(tempRoot).some((f) => f.endsWith('.pre-restore.zip'))).toBe(true);
  });

  it('rejects missing archive', async () => {
    await expect(
      restoreService.restore(join(tempRoot, 'missing.zip'), { dbPath, uploadsDir, graceMs: 0 }),
    ).rejects.toThrow(/Backup archive not found/);
  });

  it('rejects Zip Slip traversal paths', async () => {
    const evilZip = join(tempRoot, 'evil.zip');
    await buildZip(evilZip, (archive) => {
      archive.append(Buffer.from('pwned'), { name: 'xx/evil.txt' });
    });
    const rawZip = readFileSync(evilZip);
    const patched = Buffer.from(rawZip.toString('latin1').replaceAll('xx/', '../'), 'latin1');
    writeFileSync(evilZip, patched);

    await expect(
      restoreService.restore(evilZip, { dbPath, uploadsDir, graceMs: 0 }),
    ).rejects.toThrow(/Unsafe path in backup archive|invalid relative path/);
    expect(existsSync(resolveMaintenanceLockPath(dbPath)!)).toBe(false);
  });

  it('rejects corrupted SQLite database files', async () => {
    const badZip = join(tempRoot, 'bad-db.zip');
    await buildZip(badZip, (archive) => {
      archive.append(Buffer.from('not-a-sqlite-file'), { name: 'cambusa.sqlite' });
    });

    await expect(
      restoreService.restore(badZip, { dbPath, uploadsDir, graceMs: 0 }),
    ).rejects.toThrow(/not a valid SQLite 3 database/);
    expect(existsSync(resolveMaintenanceLockPath(dbPath)!)).toBe(false);
  });
});
