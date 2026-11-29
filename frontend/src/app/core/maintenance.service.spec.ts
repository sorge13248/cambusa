import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MaintenanceService } from './maintenance.service.js';

describe('MaintenanceService', () => {
  let service: MaintenanceService;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [MaintenanceService],
    });
    service = TestBed.inject(MaintenanceService);
  });

  afterEach(() => {
    service.ngOnDestroy();
    globalThis.fetch = originalFetch;
    vi.useRealTimers();
  });

  it('activates maintenance mode and polls until maintenance ends', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        maintenance: false,
        startedAt: null,
        reason: null,
        retryAfterSeconds: 5,
      }),
    } as Response);

    service.enterMaintenance(3, 'Scheduled backup in progress');
    expect(service.isMaintenance()).toBe(true);
    expect(service.countdownSeconds()).toBe(3);

    await vi.advanceTimersByTimeAsync(3000);

    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    expect(service.isMaintenance()).toBe(false);
  });

  it('does not trigger maintenance mode on network failure (offline PWA safety)', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    const active = await service.checkStatus();
    expect(active).toBe(false);
    expect(service.isMaintenance()).toBe(false);
  });
});
