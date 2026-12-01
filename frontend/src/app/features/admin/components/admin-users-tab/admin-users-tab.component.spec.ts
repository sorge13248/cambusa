import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiService } from '../../../../core/api.service.js';
import { AuthService } from '../../../../core/auth.service.js';
import { AdminUsersTabComponent } from './admin-users-tab.component.js';

describe('AdminUsersTabComponent', () => {
  let apiMock: {
    getAdminUsers: ReturnType<typeof vi.fn>;
    setAdminUserStatus: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    apiMock = {
      getAdminUsers: vi.fn().mockResolvedValue([
        {
          id: 'u-1',
          subject: 'sub-1',
          email: 'admin@cambusa.local',
          displayName: 'Admin User',
          pictureUrl: null,
          isAdmin: true,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        {
          id: 'u-2',
          subject: 'sub-2',
          email: 'user@cambusa.local',
          displayName: 'Normal User',
          pictureUrl: null,
          isAdmin: false,
          createdAt: '2026-01-02T00:00:00.000Z',
          updatedAt: '2026-01-02T00:00:00.000Z',
        },
      ]),
      setAdminUserStatus: vi.fn().mockResolvedValue({
        id: 'u-2',
        subject: 'sub-2',
        email: 'user@cambusa.local',
        displayName: 'Normal User',
        pictureUrl: null,
        isAdmin: true,
        createdAt: '2026-01-02T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
      }),
    };

    TestBed.configureTestingModule({
      imports: [AdminUsersTabComponent],
      providers: [
        { provide: ApiService, useValue: apiMock },
        {
          provide: AuthService,
          useValue: {
            currentUser: signal({ id: 'u-1', displayName: 'Admin User', email: 'admin@cambusa.local', pictureUrl: null, isAdmin: true }),
          },
        },
      ],
    });
  });

  it('loads users and toggles admin status for another user', async () => {
    const fixture: ComponentFixture<AdminUsersTabComponent> = TestBed.createComponent(AdminUsersTabComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(apiMock.getAdminUsers).toHaveBeenCalled();

    const comp = fixture.componentInstance;
    const normalUser = comp.users().find((u) => u.id === 'u-2')!;
    await comp.toggleUserAdmin(normalUser);

    expect(apiMock.setAdminUserStatus).toHaveBeenCalledWith('u-2', true);
    expect(comp.users().find((u) => u.id === 'u-2')?.isAdmin).toBe(true);
  });
});
