import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Response } from 'express';
import { MaintenanceService } from '../../services/maintenance.service.js';
import { BYPASS_MAINTENANCE_KEY } from './bypass-maintenance.decorator.js';

@Injectable()
export class MaintenanceGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly maintenanceService: MaintenanceService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    if (!this.maintenanceService.isActive()) {
      return true;
    }

    const bypass = this.reflector.getAllAndOverride<boolean>(BYPASS_MAINTENANCE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (bypass) {
      return true;
    }

    const status = this.maintenanceService.getStatus();
    const response = context.switchToHttp().getResponse<Response>();
    if (response && typeof response.setHeader === 'function') {
      response.setHeader('Retry-After', String(status.retryAfterSeconds));
    }

    throw new ServiceUnavailableException({
      statusCode: 503,
      error: 'Service Unavailable',
      code: 'MAINTENANCE_MODE',
      message: status.reason ?? 'System is undergoing scheduled maintenance. Please try again shortly.',
      retryAfterSeconds: status.retryAfterSeconds,
      startedAt: status.startedAt,
    });
  }
}
