import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { existsSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { basename, join, resolve, sep } from 'node:path';
import { Repository } from 'typeorm';
import { RestoreResult, RestoreService } from '../cli/restore.service.js';
import { User } from '../entities/index.js';
import { BackupResult, BackupService } from './backup.service.js';

export interface AdminUserDto {
  id: string;
  subject: string;
  email: string | null;
  displayName: string;
  pictureUrl: string | null;
  isAdmin: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AdminBackupFileDto {
  fileName: string;
  sizeBytes: number;
  createdAt: string;
  isPreRestore: boolean;
}

const SAFE_BACKUP_FILENAME_RE = /^[a-zA-Z0-9._-]+\.zip$/;

@Injectable()
export class AdminService {
  private readonly restoreService = new RestoreService();

  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    private readonly backupService: BackupService,
  ) {}

  async listUsers(): Promise<AdminUserDto[]> {
    const users = await this.usersRepository.find({
      order: { createdAt: 'ASC' },
    });
    return users.map((u) => this.toAdminUserDto(u));
  }

  async setUserAdminStatus(
    targetUserId: string,
    isAdmin: boolean,
    actingUserId: string,
  ): Promise<AdminUserDto> {
    if (targetUserId === actingUserId && !isAdmin) {
      throw new BadRequestException('Cannot revoke your own administrator status from the web UI');
    }

    const user = await this.usersRepository.findOne({ where: { id: targetUserId } });
    if (!user) {
      throw new NotFoundException(`User not found: ${targetUserId}`);
    }

    user.isAdmin = Boolean(isAdmin);
    const saved = await this.usersRepository.save(user);
    return this.toAdminUserDto(saved);
  }

  listBackups(): AdminBackupFileDto[] {
    const backupDir = this.backupService.resolveBackupDir();
    if (!existsSync(backupDir)) {
      return [];
    }

    return readdirSync(backupDir)
      .filter((name) => !name.startsWith('.') && name.endsWith('.zip'))
      .map((name) => {
        const fullPath = join(backupDir, name);
        const stat = statSync(fullPath);
        if (!stat.isFile()) {
          return null;
        }
        return {
          fileName: name,
          sizeBytes: stat.size,
          createdAt: stat.mtime.toISOString(),
          isPreRestore: name.endsWith('.pre-restore.zip'),
        };
      })
      .filter((item): item is AdminBackupFileDto => item !== null)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.fileName.localeCompare(a.fileName));
  }

  resolveSafeBackupPath(fileName: string): string {
    const cleanName = basename(fileName);
    if (!fileName || cleanName !== fileName || !SAFE_BACKUP_FILENAME_RE.test(cleanName)) {
      throw new BadRequestException('Invalid backup filename');
    }

    const backupDir = resolve(this.backupService.resolveBackupDir());
    const fullPath = resolve(backupDir, cleanName);

    if (!fullPath.startsWith(backupDir + sep)) {
      throw new BadRequestException('Invalid backup path');
    }

    if (!existsSync(fullPath) || !statSync(fullPath).isFile()) {
      throw new NotFoundException(`Backup file not found: ${cleanName}`);
    }

    return fullPath;
  }

  async createBackup(): Promise<BackupResult> {
    return this.backupService.runBackup('manual');
  }

  deleteBackup(fileName: string): { deleted: boolean; fileName: string } {
    const fullPath = this.resolveSafeBackupPath(fileName);
    unlinkSync(fullPath);
    return { deleted: true, fileName: basename(fullPath) };
  }

  async restoreFromBackupFile(fileName: string, safetyBackup: boolean): Promise<RestoreResult> {
    const fullPath = this.resolveSafeBackupPath(fileName);
    return this.restoreService.restore(fullPath, { safetyBackup });
  }

  async restoreFromUploadedFile(tempFilePath: string, safetyBackup: boolean): Promise<RestoreResult> {
    try {
      return await this.restoreService.restore(tempFilePath, { safetyBackup });
    } finally {
      if (existsSync(tempFilePath)) {
        try {
          unlinkSync(tempFilePath);
        } catch {
          // Ignore temp upload cleanup error
        }
      }
    }
  }

  private toAdminUserDto(user: User): AdminUserDto {
    return {
      id: user.id,
      subject: user.subject,
      email: user.email,
      displayName: user.displayName,
      pictureUrl: user.pictureUrl,
      isAdmin: Boolean(user.isAdmin),
      createdAt: user.createdAt instanceof Date ? user.createdAt.toISOString() : String(user.createdAt),
      updatedAt: user.updatedAt instanceof Date ? user.updatedAt.toISOString() : String(user.updatedAt),
    };
  }
}
