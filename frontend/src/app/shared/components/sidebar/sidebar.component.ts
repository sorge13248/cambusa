import { CommonModule, DOCUMENT } from '@angular/common';
import { Component, DestroyRef, effect, HostListener, inject, input, output } from '@angular/core';
import { LucideX } from '@lucide/angular';

@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [CommonModule, LucideX],
  templateUrl: './sidebar.component.html',
  styleUrl: './sidebar.component.scss',
})
export class SidebarComponent {
  private static readonly activePushSidebars = new Map<
    SidebarComponent,
    { position: 'left' | 'right'; width: string }
  >();

  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  readonly open = input<boolean>(false);
  readonly backdrop = input<boolean>(true);
  readonly position = input<'left' | 'right'>('right');
  readonly width = input<string>('380px');
  readonly title = input<string>('');
  readonly ariaLabel = input<string>('Sidebar');

  readonly closed = output<void>();

  constructor() {
    effect(() => {
      const isOpen = this.open();
      const hasBackdrop = this.backdrop();
      const pos = this.position();
      const width = this.width();

      this.syncPushLayout(isOpen && !hasBackdrop, pos, width);
    });

    this.destroyRef.onDestroy(() => {
      SidebarComponent.activePushSidebars.delete(this);
      this.applyActivePushState();
    });
  }

  private syncPushLayout(shouldPush: boolean, pos: 'left' | 'right', width: string): void {
    if (shouldPush) {
      SidebarComponent.activePushSidebars.set(this, { position: pos, width });
    } else {
      SidebarComponent.activePushSidebars.delete(this);
    }
    this.applyActivePushState();
  }

  private applyActivePushState(): void {
    const root = this.document.documentElement;
    const body = this.document.body;

    let rightWidth: string | null = null;
    let leftWidth: string | null = null;
    for (const cfg of SidebarComponent.activePushSidebars.values()) {
      if (cfg.position === 'right') {
        rightWidth = cfg.width;
      } else {
        leftWidth = cfg.width;
      }
    }

    if (rightWidth) {
      root.style.setProperty('--sidebar-push-right', rightWidth);
      body.classList.add('has-push-sidebar-right');
    } else {
      root.style.removeProperty('--sidebar-push-right');
      body.classList.remove('has-push-sidebar-right');
    }

    if (leftWidth) {
      root.style.setProperty('--sidebar-push-left', leftWidth);
      body.classList.add('has-push-sidebar-left');
    } else {
      root.style.removeProperty('--sidebar-push-left');
      body.classList.remove('has-push-sidebar-left');
    }
  }

  close(): void {
    this.closed.emit();
  }

  onBackdropClick(): void {
    if (this.backdrop()) {
      this.close();
    }
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.open() && this.backdrop()) {
      this.close();
    }
  }
}
