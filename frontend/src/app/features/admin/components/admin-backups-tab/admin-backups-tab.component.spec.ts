import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Dialog } from '@angular/cdk/dialog';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiService } from '../../../../core/api.service.js';
import { CliPromptRunnerService } from '../../../../shared/components/cli-prompt-modal/cli-prompt-runner.service.js';
import { AdminBackupsTabComponent } from './admin-backups-tab.component.js';

describe('AdminBackupsTabComponent', () => {
  let apiMock: {
    getAdminBackups: ReturnType<typeof vi.fn>;
    createAdminBackup: ReturnType<typeof vi.fn>;
    getAdminBackupDownloadUrl: ReturnType<typeof vi.fn>;
    deleteAdminBackup: ReturnType<typeof vi.fn>;
    getAdminPrompts: ReturnType<typeof vi.fn>;
    restoreAdminFromBackup: ReturnType<typeof vi.fn>;
    restoreAdminFromUpload: ReturnType<typeof vi.fn>;
  };
  let promptRunnerMock: {
    runPromptSequence: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    apiMock = {
      getAdminBackups: vi.fn().mockResolvedValue([
        {
          fileName: 'cambusa-backup-2026-01-01.zip',
          sizeBytes: 2048,
          createdAt: '2026-01-01T00:00:00.000Z',
          isPreRestore: false,
        },
      ]),
      createAdminBackup: vi.fn(),
      getAdminBackupDownloadUrl: vi.fn((f: string) => `/api/admin/backups/${f}/download`),
      deleteAdminBackup: vi.fn().mockResolvedValue({ deleted: true, fileName: 'cambusa-backup-2026-01-01.zip' }),
      getAdminPrompts: vi.fn().mockResolvedValue([]),
      restoreAdminFromBackup: vi.fn().mockResolvedValue({ restarting: true }),
      restoreAdminFromUpload: vi.fn(),
    };

    promptRunnerMock = {
      runPromptSequence: vi.fn().mockResolvedValue({
        cancelled: false,
        answers: { restore_confirm: true, restore_safety_backup: false },
      }),
    };

    TestBed.configureTestingModule({
      imports: [AdminBackupsTabComponent],
      providers: [
        { provide: ApiService, useValue: apiMock },
        { provide: CliPromptRunnerService, useValue: promptRunnerMock },
        { provide: Dialog, useValue: { open: vi.fn().mockReturnValue({ closed: of(true) }) } },
      ],
    });
  });

  it('loads backups and runs CLI prompt sequence before restoring from backup', async () => {
    const fixture: ComponentFixture<AdminBackupsTabComponent> = TestBed.createComponent(AdminBackupsTabComponent);
    fixture.detectChanges();
    await fixture.whenStable();

    const comp = fixture.componentInstance;
    expect(apiMock.getAdminBackups).toHaveBeenCalled();

    await comp.restoreFromBackup(comp.backups()[0]);
    expect(apiMock.getAdminPrompts).toHaveBeenCalledWith('restore');
    expect(promptRunnerMock.runPromptSequence).toHaveBeenCalled();
    expect(apiMock.restoreAdminFromBackup).toHaveBeenCalledWith('cambusa-backup-2026-01-01.zip', false);
  });
});
