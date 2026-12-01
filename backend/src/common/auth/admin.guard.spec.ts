import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { AdminGuard } from './admin.guard.js';

function createMockContext(user?: { isAdmin?: boolean }): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

describe('AdminGuard', () => {
  const guard = new AdminGuard();

  it('allows access when user.isAdmin is true', () => {
    expect(guard.canActivate(createMockContext({ isAdmin: true }))).toBe(true);
  });

  it('throws ForbiddenException when user.isAdmin is false', () => {
    expect(() => guard.canActivate(createMockContext({ isAdmin: false }))).toThrow(
      ForbiddenException,
    );
  });

  it('throws ForbiddenException when user is missing', () => {
    expect(() => guard.canActivate(createMockContext(undefined))).toThrow(ForbiddenException);
  });
});
