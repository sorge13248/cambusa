import { BadRequestException, NotFoundException } from '@nestjs/common';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Repository } from 'typeorm';
import { User } from '../entities/index.js';
import { AdminService } from './admin.service.js';
import { BackupService } from './backup.service.js';

describe('AdminService', () => {
  let tempDir: string;
  let mockUsersRepo: {
    find: ReturnType<typeof vi.fn>;
    findOne: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
  };
  let mockBackupService: {
    resolveBackupDir: ReturnType<typeof vi.fn>;
    runBackup: ReturnType<typeof vi.fn>;
  };
  let service: AdminService;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'cambusa-admin-test-'));
    mockUsersRepo = {
      find: vi.fn(),
      findOne: vi.fn(),
      save: vi.fn((u: User) => Promise.resolve(u)),
    };
    mockBackupService = {
      resolveBackupDir: vi.fn(() => tempDir),
      runBackup: vi.fn(),
    };
    service = new AdminService(
      mockUsersRepo as unknown as Repository<User>,
      mockBackupService as unknown as BackupService,
    );
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('prevents an admin from revoking their own admin status', async () => {
    await expect(service.setUserAdminStatus('u-1', false, 'u-1')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('allows updating another user admin status', async () => {
    const user = {
      id: 'u-2',
      subject: 'sub-2',
      email: 'u2@example.com',
      displayName: 'User Two',
      pictureUrl: null,
      isAdmin: false,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    } as User;
    mockUsersRepo.findOne.mockResolvedValue(user);

    const updated = await service.setUserAdminStatus('u-2', true, 'u-1');
    expect(updated.isAdmin).toBe(true);
    expect(mockUsersRepo.save).toHaveBeenCalledWith(expect.objectContaining({ id: 'u-2', isAdmin: true }));
  });

  it('lists only non-hidden .zip files in backupDir', () => {
    writeFileSync(join(tempDir, 'cambusa-backup-2026-01-01.zip'), 'zip');
    writeFileSync(join(tempDir, 'cambusa-backup-2026-01-02.pre-restore.zip'), 'zip');
    writeFileSync(join(tempDir, '.cambusa-backup-tmp.zip'), 'tmp');
    writeFileSync(join(tempDir, 'cambusa.sqlite'), 'db');

    const list = service.listBackups();
    expect(list.map((b) => b.fileName).sort()).toEqual([
      'cambusa-backup-2026-01-01.zip',
      'cambusa-backup-2026-01-02.pre-restore.zip',
    ]);
    const preRestore = list.find((b) => b.fileName.includes('pre-restore'));
    expect(preRestore?.isPreRestore).toBe(true);
  });

  it('rejects path traversal and non-zip filenames', () => {
    expect(() => service.resolveSafeBackupPath('../secret.zip')).toThrow(BadRequestException);
    expect(() => service.resolveSafeBackupPath('notes.txt')).toThrow(BadRequestException);
    expect(() => service.resolveSafeBackupPath('missing.zip')).toThrow(NotFoundException);
  });

  it('deletes an existing safe backup file', () => {
    writeFileSync(join(tempDir, 'cambusa-backup-test.zip'), 'zip');
    const result = service.deleteBackup('cambusa-backup-test.zip');
    expect(result).toEqual({ deleted: true, fileName: 'cambusa-backup-test.zip' });
    expect(service.listBackups()).toEqual([]);
  });
});
