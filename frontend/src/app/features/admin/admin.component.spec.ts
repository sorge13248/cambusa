import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Dialog } from '@angular/cdk/dialog';
import { signal } from '@angular/core';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiService } from '../../core/api.service.js';
import { AuthService } from '../../core/auth.service.js';
import { CliPromptRunnerService } from '../../shared/components/cli-prompt-modal/cli-prompt-runner.service.js';
import { AdminComponent } from './admin.component.js';

describe('AdminComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [AdminComponent],
      providers: [
        {
          provide: ApiService,
          useValue: {
            getAdminUsers: vi.fn().mockResolvedValue([]),
            getAdminBackups: vi.fn().mockResolvedValue([]),
          },
        },
        {
          provide: AuthService,
          useValue: {
            currentUser: signal({ id: 'u-1', displayName: 'Admin User', email: 'admin@cambusa.local', pictureUrl: null, isAdmin: true }),
          },
        },
        { provide: CliPromptRunnerService, useValue: { runPromptSequence: vi.fn() } },
        { provide: Dialog, useValue: { open: vi.fn().mockReturnValue({ closed: of(false) }) } },
      ],
    });
  });

  it('renders users tab by default and switches to backups tab', async () => {
    const fixture: ComponentFixture<AdminComponent> = TestBed.createComponent(AdminComponent);
    fixture.detectChanges();
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-admin-users-tab')).not.toBeNull();
    expect(el.querySelector('app-admin-backups-tab')).toBeNull();

    fixture.componentInstance.activeTab.set('backups');
    fixture.detectChanges();

    expect(el.querySelector('app-admin-users-tab')).toBeNull();
    expect(el.querySelector('app-admin-backups-tab')).not.toBeNull();
  });
});
