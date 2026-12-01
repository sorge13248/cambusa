import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response as HttpResponse } from 'express';
import { createReadStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { AdminGuard } from '../common/auth/admin.guard.js';
import { AuthUser } from '../common/auth/auth.types.js';
import { BearerJwtGuard } from '../common/auth/bearer-jwt.guard.js';
import { CurrentUser } from '../common/auth/current-user.decorator.js';
import { getPromptsForCommand } from '../common/cli/prompts/index.js';
import { AdminService } from '../services/admin.service.js';

interface UploadedZipFile {
  path: string;
  originalname: string;
  size: number;
}

@Controller('admin')
@UseGuards(BearerJwtGuard, AdminGuard)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('users')
  listUsers() {
    return this.adminService.listUsers();
  }

  @Patch('users/:id/admin')
  setUserAdminStatus(
    @Param('id') id: string,
    @Body() body: { isAdmin?: unknown },
    @CurrentUser() user: AuthUser,
  ) {
    if (typeof body?.isAdmin !== 'boolean') {
      throw new BadRequestException('isAdmin must be a boolean');
    }
    return this.adminService.setUserAdminStatus(id, body.isAdmin, user.id);
  }

  @Get('backups')
  listBackups() {
    return this.adminService.listBackups();
  }

  @Post('backups')
  createBackup() {
    return this.adminService.createBackup();
  }

  @Get('backups/:fileName/download')
  downloadBackup(@Param('fileName') fileName: string, @Res() res: HttpResponse) {
    const fullPath = this.adminService.resolveSafeBackupPath(fileName);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    createReadStream(fullPath).pipe(res);
  }

  @Delete('backups/:fileName')
  deleteBackup(@Param('fileName') fileName: string) {
    return this.adminService.deleteBackup(fileName);
  }

  @Get('prompts/:command')
  getPrompts(@Param('command') command: string) {
    const prompts = getPromptsForCommand(command);
    if (!prompts) {
      throw new NotFoundException(`No prompts registered for command: ${command}`);
    }
    return prompts;
  }

  @Post('restore/from-backup')
  async restoreFromBackup(
    @Body() body: { fileName?: unknown; safetyBackup?: unknown },
  ) {
    if (typeof body?.fileName !== 'string' || !body.fileName.trim()) {
      throw new BadRequestException('fileName is required');
    }
    const safetyBackup = typeof body.safetyBackup === 'boolean' ? body.safetyBackup : true;
    const result = await this.adminService.restoreFromBackupFile(body.fileName.trim(), safetyBackup);
    return { ...result, restarting: true };
  }

  @Post('restore/upload')
  @UseInterceptors(
    FileInterceptor('file', {
      dest: tmpdir(),
      limits: { fileSize: 512 * 1024 * 1024 },
    }),
  )
  async restoreFromUpload(
    @UploadedFile() file?: UploadedZipFile,
    @Body('safetyBackup') safetyBackupRaw?: string,
  ) {
    if (!file?.path) {
      throw new BadRequestException('Backup ZIP file is required');
    }
    const safetyBackup = safetyBackupRaw !== 'false';
    const result = await this.adminService.restoreFromUploadedFile(file.path, safetyBackup);
    return { ...result, restarting: true };
  }
}
