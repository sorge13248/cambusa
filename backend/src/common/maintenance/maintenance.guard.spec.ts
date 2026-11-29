import { ExecutionContext, ServiceUnavailableException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MaintenanceService } from '../../services/maintenance.service.js';
import { MaintenanceGuard } from './maintenance.guard.js';

describe('MaintenanceGuard', () => {
  let guard: MaintenanceGuard;
  let maintenanceService: MaintenanceService;
  let reflector: Reflector;

  beforeEach(() => {
    maintenanceService = new MaintenanceService();
    reflector = new Reflector();
    guard = new MaintenanceGuard(reflector, maintenanceService);
  });

  function createContext(bypass = false) {
    const setHeader = vi.fn();
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue(bypass);
    const context = {
      getHandler: () => () => {},
      getClass: () => class {},
      switchToHttp: () => ({
        getResponse: () => ({ setHeader }),
      }),
    } as unknown as ExecutionContext;
    return { context, setHeader };
  }

  it('allows all requests when maintenance mode is disabled', () => {
    const { context } = createContext(false);
    expect(guard.canActivate(context)).toBe(true);
  });

  it('throws ServiceUnavailableException with MAINTENANCE_MODE and Retry-After header when active', () => {
    maintenanceService.enable('Scheduled backup in progress');
    const { context, setHeader } = createContext(false);

    try {
      guard.canActivate(context);
      expect.unreachable('Expected MaintenanceGuard to throw ServiceUnavailableException');
    } catch (err) {
      expect(err).toBeInstanceOf(ServiceUnavailableException);
      const response = (err as ServiceUnavailableException).getResponse() as Record<string, unknown>;
      expect(response.code).toBe('MAINTENANCE_MODE');
      expect(response.statusCode).toBe(503);
      expect(setHeader).toHaveBeenCalledWith('Retry-After', '5');
    }
  });

  it('allows requests decorated with @BypassMaintenance() even when maintenance is active', () => {
    maintenanceService.enable('Scheduled backup in progress');
    const { context } = createContext(true);
    expect(guard.canActivate(context)).toBe(true);
  });
});
