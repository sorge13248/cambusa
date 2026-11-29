import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { maintenanceInterceptor } from './maintenance.interceptor.js';
import { MaintenanceService } from './maintenance.service.js';

describe('maintenanceInterceptor', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let maintenanceService: MaintenanceService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([maintenanceInterceptor])),
        provideHttpClientTesting(),
        MaintenanceService,
      ],
    });
    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
    maintenanceService = TestBed.inject(MaintenanceService);
  });

  afterEach(() => {
    maintenanceService.ngOnDestroy();
    httpMock.verify();
  });

  it('enters maintenance mode on 503 with MAINTENANCE_MODE code', () => {
    const enterSpy = vi.spyOn(maintenanceService, 'enterMaintenance');
    let caughtStatus = 0;

    http.get('/api/products').subscribe({
      error: (err) => {
        caughtStatus = err.status;
      },
    });

    const req = httpMock.expectOne('/api/products');
    req.flush(
      { code: 'MAINTENANCE_MODE', retryAfterSeconds: 5, message: 'Backup running' },
      { status: 503, statusText: 'Service Unavailable' },
    );

    expect(caughtStatus).toBe(503);
    expect(enterSpy).toHaveBeenCalledWith(5, 'Backup running');
    expect(maintenanceService.isMaintenance()).toBe(true);
  });

  it('ignores network errors (status 0) so offline PWA usage is unaffected', () => {
    const enterSpy = vi.spyOn(maintenanceService, 'enterMaintenance');

    http.get('/api/products').subscribe({ error: () => {} });
    const req = httpMock.expectOne('/api/products');
    req.error(new ProgressEvent('error'));

    expect(enterSpy).not.toHaveBeenCalled();
    expect(maintenanceService.isMaintenance()).toBe(false);
  });
});
