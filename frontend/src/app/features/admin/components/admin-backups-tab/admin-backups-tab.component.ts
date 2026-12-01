import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, inject, input, OnInit, output, signal, ViewChild } from '@angular/core';
import { Dialog } from '@angular/cdk/dialog';
import {
  LucideDatabaseBackup,
  LucideDownload,
  LucideRefreshCw,
  LucideTrash2,
  LucideUpload,
} from '@lucide/angular';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../../../../core/api.service.js';
import { AdminBackupFileDto } from '../../../../core/models.js';
import { CliPromptRunnerService } from '../../../../shared/components/cli-prompt-modal/cli-prompt-runner.service.js';
import {
  ConfirmModalComponent,
  ConfirmModalData,
} from '../../../../shared/components/confirm-modal/confirm-modal.component.js';

@Component({
  selector: 'app-admin-backups-tab',
  standalone: true,
  imports: [
    CommonModule,
    LucideDatabaseBackup,
    LucideDownload,
    LucideRefreshCw,
    LucideTrash2,
    LucideUpload,
  ],
  templateUrl: './admin-backups-tab.component.html',
  styleUrl: './admin-backups-tab.component.scss',
})
export class AdminBackupsTabComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly dialog = inject(Dialog);
  private readonly promptRunner = inject(CliPromptRunnerService);

  @ViewChild('zipFileInput') zipFileInput?: ElementRef<HTMLInputElement>;

  readonly isRestarting = input<boolean>(false);
  readonly notify = output<{ type: 'success' | 'error'; message: string }>();
  readonly restoreStarted = output<void>();

  readonly backups = signal<AdminBackupFileDto[]>([]);
  readonly isLoading = signal<boolean>(false);
  readonly isCreatingBackup = signal<boolean>(false);
  readonly isRestoring = signal<boolean>(false);
  readonly pendingBackupName = signal<string | null>(null);

  ngOnInit(): void {
    void this.loadBackups();
  }

  async loadBackups(): Promise<void> {
    this.isLoading.set(true);
    try {
      const list = await this.api.getAdminBackups();
      this.backups.set(list);
    } catch (err) {
      this.notify.emit({ type: 'error', message: this.extractError(err, 'Failed to load backups') });
    } finally {
      this.isLoading.set(false);
    }
  }

  async createBackup(): Promise<void> {
    this.isCreatingBackup.set(true);
    try {
      const result = await this.api.createAdminBackup();
      this.notify.emit({
        type: 'success',
        message: `Backup created: ${result.fileName} (${this.formatBytes(result.sizeBytes)})`,
      });
      await this.loadBackups();
    } catch (err) {
      this.notify.emit({ type: 'error', message: this.extractError(err, 'Failed to create backup') });
    } finally {
      this.isCreatingBackup.set(false);
    }
  }

  getDownloadUrl(fileName: string): string {
    return this.api.getAdminBackupDownloadUrl(fileName);
  }

  async deleteBackup(backup: AdminBackupFileDto): Promise<void> {
    const ref = this.dialog.open<boolean, ConfirmModalData>(ConfirmModalComponent, {
      data: {
        title: 'Delete Backup Archive',
        message: `Are you sure you want to permanently delete "${backup.fileName}"?`,
        confirmLabel: 'Delete',
        confirmVariant: 'danger',
      },
    });

    const confirmed = await firstValueFrom(ref.closed);
    if (!confirmed) {
      return;
    }

    this.pendingBackupName.set(backup.fileName);
    try {
      await this.api.deleteAdminBackup(backup.fileName);
      this.backups.update((list) => list.filter((b) => b.fileName !== backup.fileName));
      this.notify.emit({ type: 'success', message: `Deleted backup "${backup.fileName}".` });
    } catch (err) {
      this.notify.emit({ type: 'error', message: this.extractError(err, 'Failed to delete backup') });
    } finally {
      this.pendingBackupName.set(null);
    }
  }

  async restoreFromBackup(backup: AdminBackupFileDto): Promise<void> {
    const prompts = await this.fetchRestorePrompts();
    if (!prompts) return;

    const promptResult = await this.promptRunner.runPromptSequence(prompts, [
      `Source: ${backup.fileName}`,
      `Size: ${this.formatBytes(backup.sizeBytes)}`,
    ]);
    if (promptResult.cancelled) {
      return;
    }

    const safetyBackup = Boolean(promptResult.answers['restore_safety_backup']);
    this.isRestoring.set(true);
    try {
      await this.api.restoreAdminFromBackup(backup.fileName, safetyBackup);
      this.isRestoring.set(false);
      this.restoreStarted.emit();
    } catch (err) {
      this.isRestoring.set(false);
      this.notify.emit({ type: 'error', message: this.extractError(err, 'System restore failed') });
    }
  }

  triggerZipUpload(): void {
    this.zipFileInput?.nativeElement.click();
  }

  async onZipFileSelected(event: Event): Promise<void> {
    const inputEl = event.target as HTMLInputElement;
    const file = inputEl.files?.[0];
    inputEl.value = '';
    if (!file) {
      return;
    }

    const prompts = await this.fetchRestorePrompts();
    if (!prompts) return;

    const promptResult = await this.promptRunner.runPromptSequence(prompts, [
      `Uploaded archive: ${file.name}`,
      `Size: ${this.formatBytes(file.size)}`,
    ]);
    if (promptResult.cancelled) {
      return;
    }

    const safetyBackup = Boolean(promptResult.answers['restore_safety_backup']);
    this.isRestoring.set(true);
    try {
      await this.api.restoreAdminFromUpload(file, safetyBackup);
      this.isRestoring.set(false);
      this.restoreStarted.emit();
    } catch (err) {
      this.isRestoring.set(false);
      this.notify.emit({
        type: 'error',
        message: this.extractError(err, 'System restore from upload failed'),
      });
    }
  }

  formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  formatDate(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  }

  private async fetchRestorePrompts() {
    try {
      return await this.api.getAdminPrompts('restore');
    } catch (err) {
      this.notify.emit({
        type: 'error',
        message: this.extractError(err, 'Failed to load restore prompts'),
      });
      return null;
    }
  }

  private extractError(err: unknown, fallback: string): string {
    if (err instanceof HttpErrorResponse) {
      const msg = err.error?.message;
      if (typeof msg === 'string' && msg.trim()) return msg;
      if (Array.isArray(msg) && msg.length > 0) return String(msg[0]);
    }
    if (err instanceof Error && err.message) return err.message;
    return fallback;
  }
}
