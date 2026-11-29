import { DataSource, Repository } from 'typeorm';
import { User } from '../entities/index.js';

export class UserAdminService {
  private readonly usersRepository: Repository<User>;

  constructor(dataSource: DataSource) {
    this.usersRepository = dataSource.getRepository(User);
  }

  async listUsers(): Promise<User[]> {
    return this.usersRepository.find({
      order: { createdAt: 'ASC' },
    });
  }

  async setAdminStatus(identifier: string, isAdmin: boolean): Promise<User> {
    const trimmed = identifier.trim();
    if (!trimmed) {
      throw new Error('User identifier (id, email, or subject) is required');
    }

    const matches = await this.usersRepository.find({
      where: [{ id: trimmed }, { email: trimmed }, { subject: trimmed }],
    });

    if (matches.length === 0) {
      throw new Error(`No user found matching "${trimmed}" (checked id, email, and subject)`);
    }

    if (matches.length > 1) {
      throw new Error(
        `Multiple users matched "${trimmed}". Please specify the exact user UUID.`,
      );
    }

    const user = matches[0];
    user.isAdmin = isAdmin;
    return this.usersRepository.save(user);
  }
}
