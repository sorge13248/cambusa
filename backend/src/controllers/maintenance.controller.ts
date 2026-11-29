import { Controller, Get, Header } from '@nestjs/common';
import { BypassMaintenance } from '../common/maintenance/bypass-maintenance.decorator.js';
import { MaintenanceService, MaintenanceStatus } from '../services/maintenance.service.js';

@BypassMaintenance()
@Controller('maintenance')
export class MaintenanceController {
  constructor(private readonly maintenanceService: MaintenanceService) {}

  @Get('status')
  @Header('Cache-Control', 'no-store')
  getStatus(): MaintenanceStatus {
    return this.maintenanceService.getStatus();
  }
}
