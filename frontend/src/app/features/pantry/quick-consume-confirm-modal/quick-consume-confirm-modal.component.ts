import { CommonModule } from '@angular/common';
import { Component, NgZone, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  LucideCalendar,
  LucideCheck,
  LucideClock,
  LucideMapPin,
  LucidePackage,
  LucidePackageOpen,
  LucideUtensils,
  LucideX,
} from '@lucide/angular';
import { Product, StockItem } from '../../../core/models.js';
import { LocalDatePipe } from '../../../shared/pipes/local-date.pipe.js';

export interface QuickConsumeConfirmData {
  product: Product;
  stockItem: StockItem;
  timerSeconds?: number;
}

export type QuickConsumeConfirmAction = 'consume' | 'open' | 'cancel';

@Component({
  selector: 'app-quick-consume-confirm-modal',
  standalone: true,
  imports: [
    CommonModule,
    LucideCalendar,
    LucideClock,
    LucideMapPin,
    LucidePackage,
    LucideUtensils,
    LucidePackageOpen,
    LucideCheck,
    LucideX,
    LocalDatePipe,
  ],
  templateUrl: './quick-consume-confirm-modal.component.html',
  styleUrl: './quick-consume-confirm-modal.component.scss',
})
export class QuickConsumeConfirmModalComponent implements OnInit, OnDestroy {
  readonly data = inject<QuickConsumeConfirmData>(DIALOG_DATA);
  private readonly dialogRef = inject(DialogRef<QuickConsumeConfirmAction>);
  private readonly ngZone = inject(NgZone);

  readonly totalSeconds =
    this.data?.timerSeconds && Number(this.data.timerSeconds) > 0
      ? Number(this.data.timerSeconds)
      : 10;
  readonly remainingSeconds = signal<number>(this.totalSeconds);
  readonly progressPercent = signal<number>(100);
  readonly imageError = signal<boolean>(false);

  readonly primaryPictureUrl = computed<string | null>(() => {
    if (this.imageError()) return null;
    const fileName =
      this.data?.product?.pictureFileNames?.[0] ||
      this.data?.stockItem?.productPictureFileNames?.[0] ||
      this.data?.stockItem?.productPictureFileName ||
      null;
    return fileName ? `/api/products/pictures/${fileName}` : null;
  });

  private intervalId: any = null;

  get locationDisplay(): string {
    return this.data?.stockItem?.locationName || 'Default storage';
  }

  get expirationUrgencyClass(): string {
    return `urgency-${this.data?.stockItem?.urgency || 'none'}`;
  }

  get expirationRelativeLabel(): string | null {
    if (!this.data?.stockItem?.bestBeforeDate) {
      return null;
    }
    const days = this.data.stockItem.daysUntilExpiration;
    if (days === null || days === undefined) {
      return null;
    }
    if (days < 0) {
      const absDays = Math.abs(days);
      return `Expired ${absDays} ${absDays === 1 ? 'day' : 'days'} ago`;
    }
    if (days === 0) {
      return 'Expires today';
    }
    if (days === 1) {
      return 'Expires tomorrow';
    }
    return `In ${days} days`;
  }

  get quantityDisplay(): string {
    const amount = this.data?.stockItem?.amount;
    if (!amount) return '';
    const unit = this.data?.stockItem?.quName;
    return unit ? `${amount} ${unit}` : `${amount}x`;
  }

  ngOnInit(): void {
    const startTime = Date.now();
    const durationMs = this.totalSeconds * 1000;

    this.intervalId = setInterval(() => {
      this.ngZone.run(() => {
        if (!this.intervalId) return;

        const elapsed = Date.now() - startTime;
        const leftMs = Math.max(0, durationMs - elapsed);
        const leftSec = Math.ceil(leftMs / 1000);

        this.remainingSeconds.set(leftSec);
        this.progressPercent.set((leftMs / durationMs) * 100);

        if (leftMs <= 0) {
          this.confirm();
        }
      });
    }, 100);
  }

  ngOnDestroy(): void {
    this.clearTimer();
  }

  onImageError(): void {
    this.imageError.set(true);
  }

  confirm(): void {
    this.clearTimer();
    this.ngZone.run(() => {
      this.dialogRef.close('consume');
    });
  }

  markAsOpen(): void {
    this.clearTimer();
    this.ngZone.run(() => {
      this.dialogRef.close('open');
    });
  }

  cancel(): void {
    this.clearTimer();
    this.ngZone.run(() => {
      this.dialogRef.close('cancel');
    });
  }

  private clearTimer(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }
}
