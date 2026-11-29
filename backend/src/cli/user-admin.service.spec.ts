import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { User } from '../entities/index.js';
import { UserAdminService } from './user-admin.service.js';

describe('UserAdminService', () => {
  let dataSource: DataSource;
  let service: UserAdminService;

  beforeEach(async () => {
    dataSource = new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [User],
      synchronize: true,
    });
    await dataSource.initialize();
    service = new UserAdminService(dataSource);

    const repo = dataSource.getRepository(User);
    await repo.save([
      repo.create({
        subject: 'oidc-sub-1',
        email: 'alice@example.com',
        displayName: 'Alice',
        pictureUrl: null,
      }),
      repo.create({
        subject: 'oidc-sub-2',
        email: 'bob@example.com',
        displayName: 'Bob',
        pictureUrl: null,
      }),
    ]);
  });

  afterEach(async () => {
    if (dataSource.isInitialized) {
      await dataSource.destroy();
    }
  });

  it('lists users with default isAdmin=false', async () => {
    const users = await service.listUsers();
    expect(users).toHaveLength(2);
    expect(users.every((u) => u.isAdmin === false)).toBe(true);
  });

  it('promotes and revokes admin by email, subject, and id', async () => {
    const promotedByEmail = await service.setAdminStatus('alice@example.com', true);
    expect(promotedByEmail.isAdmin).toBe(true);

    const promotedBySubject = await service.setAdminStatus('oidc-sub-2', true);
    expect(promotedBySubject.isAdmin).toBe(true);

    const revokedById = await service.setAdminStatus(promotedByEmail.id, false);
    expect(revokedById.isAdmin).toBe(false);
  });

  it('throws when no user matches identifier', async () => {
    await expect(service.setAdminStatus('nobody@example.com', true)).rejects.toThrow(
      /No user found matching/,
    );
  });
});
