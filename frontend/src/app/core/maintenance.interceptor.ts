import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { MaintenanceService } from './maintenance.service.js';

export const maintenanceInterceptor: HttpInterceptorFn = (request, next) => {
  if (!request.url.startsWith('/api') || request.url.startsWith('/api/maintenance/status')) {
    return next(request);
  }

  const maintenanceService = inject(MaintenanceService);

  return next(request).pipe(
    catchError((error: unknown) => {
      if (
        error instanceof HttpErrorResponse &&
        error.status === 503 &&
        error.error?.code === 'MAINTENANCE_MODE'
      ) {
        maintenanceService.enterMaintenance(
          error.error?.retryAfterSeconds ?? 5,
          error.error?.message ?? null,
        );
      }
      return throwError(() => error);
    }),
  );
};
