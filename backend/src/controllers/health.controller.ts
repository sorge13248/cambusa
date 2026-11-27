import { Controller, Get } from '@nestjs/common';
import { BypassMaintenance } from '../common/maintenance/bypass-maintenance.decorator.js';
import { MaintenanceService } from '../services/maintenance.service.js';

@BypassMaintenance()
@Controller('health')
export class HealthController {
  constructor(private readonly maintenanceService: MaintenanceService) {}

  @Get()
  check() {
    return {
      status: 'ok',
      service: 'cambusa-backend',
      maintenance: this.maintenanceService.isActive(),
      timestamp: new Date().toISOString(),
    };
  }
}
