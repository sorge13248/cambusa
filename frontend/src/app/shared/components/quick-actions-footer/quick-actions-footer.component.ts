import { CommonModule } from '@angular/common';
import { Component, inject, output } from '@angular/core';
import { Dialog } from '@angular/cdk/dialog';
import { LucideShoppingCart, LucideUtensils } from '@lucide/angular';
import { SyncService } from '../../../core/sync.service.js';

@Component({
  selector: 'app-quick-actions-footer',
  standalone: true,
  imports: [CommonModule, LucideUtensils, LucideShoppingCart],
  templateUrl: './quick-actions-footer.component.html',
  styleUrl: './quick-actions-footer.component.scss',
})
export class QuickActionsFooterComponent {
  private readonly dialog = inject(Dialog);
  private readonly sync = inject(SyncService);

  readonly stockChanged = output<void>();

  async openQuickConsume(): Promise<void> {
    const { PantryQuickConsumeModalComponent } = await import(
      '../../../features/pantry/pantry-quick-consume-modal/pantry-quick-consume-modal.component.js'
    );
    const ref = this.dialog.open(PantryQuickConsumeModalComponent, {
      disableClose: true,
    });

    ref.closed.subscribe(() => {
      this.stockChanged.emit();
      this.sync.notifyDataRefreshed();
    });
  }

  async openQuickPurchase(): Promise<void> {
    const { PantryAddItemModalComponent } = await import(
      '../../../features/pantry/pantry-add-item-modal/pantry-add-item-modal.component.js'
    );
    const ref = this.dialog.open(PantryAddItemModalComponent, {
      disableClose: true,
      data: {
        quickPurchaseMode: true,
        startWithScanner: true,
      },
    });

    ref.closed.subscribe(() => {
      this.stockChanged.emit();
      this.sync.notifyDataRefreshed();
    });
  }
}
