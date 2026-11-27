import { SetMetadata } from '@nestjs/common';

export const BYPASS_MAINTENANCE_KEY = 'bypassMaintenance';

/**
 * Marks a controller or route handler as accessible while the application
 * is in maintenance mode (e.g. health checks and maintenance status polling).
 */
export const BypassMaintenance = () => SetMetadata(BYPASS_MAINTENANCE_KEY, true);
