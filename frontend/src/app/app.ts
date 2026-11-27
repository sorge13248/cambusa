import { Component, inject, OnInit } from '@angular/core';
import { AuthService } from './core/auth.service.js';
import { MaintenanceService } from './core/maintenance.service.js';
import { SyncService } from './core/sync.service.js';
import { PwaUpdateService } from './core/pwa-update.service.js';
import { AppShellComponent } from './layout/app-shell.component.js';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [AppShellComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App implements OnInit {
  private auth = inject(AuthService);
  private maintenance = inject(MaintenanceService);
  private sync = inject(SyncService);
  private pwaUpdate = inject(PwaUpdateService);

  async ngOnInit(): Promise<void> {
    this.pwaUpdate.init();
    try {
      const inMaintenance = await this.maintenance.checkStatus();
      await this.auth.init();
      if (this.auth.isAuthenticated() && !inMaintenance) {
        await this.sync.sync();
      }
    } catch (e) {
      console.warn('Initial auth/sync bootstrap failed (offline or unauthenticated):', e);
    }
  }
}
