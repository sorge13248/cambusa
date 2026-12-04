import {
  Directive,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  Output,
  Renderer2,
  SimpleChanges,
} from '@angular/core';
import { normalizeForSearch } from '../../core/text.utils.js';

export interface AutocompleteOption {
  id: string;
  label: string;
  subLabel?: string;
}

@Directive({
  selector: 'input[appAutocomplete]',
  standalone: true,
})
export class AutocompleteDirective implements OnInit, OnChanges, OnDestroy {
  @Input('appAutocomplete') options: AutocompleteOption[] = [];
  @Input() selectedId: string | null = null;
  @Input() allowEmpty = true;

  @Output() selectedIdChange = new EventEmitter<string | null>();
  @Output() validityChange = new EventEmitter<boolean>();

  private dropdownEl: HTMLElement | null = null;
  private filteredOptions: AutocompleteOption[] = [];
  private activeIndex = -1;
  private isOpen = false;

  private documentClickListener: (() => void) | null = null;
  private readonly onDocumentScroll = (event: Event) => {
    if (this.isOpen && event.target !== this.dropdownEl) {
      this.updatePosition();
    }
  };

  constructor(
    private readonly el: ElementRef<HTMLInputElement>,
    private readonly renderer: Renderer2,
  ) {}

  ngOnInit() {
    this.createDropdown();
    this.updateInitialValue();

    // Close on outside click
    this.documentClickListener = this.renderer.listen('document', 'click', (event: MouseEvent) => {
      if (!this.el.nativeElement.contains(event.target as Node) && !this.dropdownEl?.contains(event.target as Node)) {
        this.closeDropdown();
        this.validateCurrentText();
      }
    });

    // Reposition when any scrollable ancestor (e.g. modal body) scrolls
    document.addEventListener('scroll', this.onDocumentScroll, true);
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['selectedId'] || changes['options']) {
      this.updateInitialValue();
    }
  }

  ngOnDestroy() {
    if (this.documentClickListener) this.documentClickListener();
    document.removeEventListener('scroll', this.onDocumentScroll, true);
    this.hidePopoverIfSupported();
    if (this.dropdownEl && this.dropdownEl.parentNode) {
      this.dropdownEl.parentNode.removeChild(this.dropdownEl);
    }
  }

  private updateInitialValue() {
    if (this.selectedId) {
      const match = this.options.find((o) => o.id === this.selectedId);
      if (match) {
        this.el.nativeElement.value = match.label;
        this.validityChange.emit(true);
        return;
      }
    } else if (this.allowEmpty && !this.el.nativeElement.value.trim()) {
      this.validityChange.emit(true);
    }
  }

  private isReadOnlyOrDisabled(): boolean {
    return this.el.nativeElement.disabled || this.el.nativeElement.readOnly;
  }

  @HostListener('click')
  onClick() {
    if (this.isReadOnlyOrDisabled()) return;
    if (!this.isOpen) {
      this.showOptionsForCurrentInput();
    }
  }

  @HostListener('focus')
  onFocus() {
    if (this.isReadOnlyOrDisabled()) return;
    this.showOptionsForCurrentInput();
  }

  private showOptionsForCurrentInput() {
    const raw = this.el.nativeElement.value.trim();
    this.activeIndex = -1;

    if (!raw) {
      this.filteredOptions = this.options.slice(0, 30);
    } else {
      this.filteredOptions = this.filterOptions(raw);
    }

    this.renderDropdown();
  }

  @HostListener('input')
  onInput() {
    if (this.isReadOnlyOrDisabled()) return;
    const raw = this.el.nativeElement.value.trim();
    this.activeIndex = -1;

    if (!raw) {
      this.selectedId = null;
      this.selectedIdChange.emit(null);
      this.validityChange.emit(this.allowEmpty);
      this.filteredOptions = this.options.slice(0, 30);
      this.renderDropdown();
      return;
    }

    this.filteredOptions = this.filterOptions(raw);

    // Exact match check
    const exact = this.findExactOption(raw);
    if (exact) {
      this.selectedId = exact.id;
      this.selectedIdChange.emit(exact.id);
      this.validityChange.emit(true);
    } else {
      this.selectedId = null;
      this.selectedIdChange.emit(null);
      this.validityChange.emit(false);
    }

    this.renderDropdown();
  }

  @HostListener('blur')
  onBlur() {
    // Delay slightly to permit click on dropdown item
    setTimeout(() => {
      this.validateCurrentText();
    }, 200);
  }

  @HostListener('keydown', ['$event'])
  onKeyDown(event: KeyboardEvent) {
    if (this.isReadOnlyOrDisabled()) return;
    if (!this.isOpen && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      this.showOptionsForCurrentInput();
      return;
    }

    if (!this.isOpen) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (this.filteredOptions.length > 0) {
        this.activeIndex = (this.activeIndex + 1) % this.filteredOptions.length;
        this.updateActiveHighlight();
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (this.filteredOptions.length > 0) {
        this.activeIndex = (this.activeIndex - 1 + this.filteredOptions.length) % this.filteredOptions.length;
        this.updateActiveHighlight();
      }
    } else if (event.key === 'Enter') {
      if (this.activeIndex >= 0 && this.activeIndex < this.filteredOptions.length) {
        event.preventDefault();
        this.selectOption(this.filteredOptions[this.activeIndex]);
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      this.closeDropdown();
    }
  }

  private validateCurrentText() {
    const text = this.el.nativeElement.value.trim();
    if (!text) {
      if (this.allowEmpty) {
        this.selectedId = null;
        this.selectedIdChange.emit(null);
        this.validityChange.emit(true);
      } else {
        this.validityChange.emit(false);
      }
      return;
    }

    const matched = this.findExactOption(text);
    if (matched) {
      this.el.nativeElement.value = matched.label;
      if (this.selectedId !== matched.id) {
        this.selectedId = matched.id;
        this.selectedIdChange.emit(matched.id);
      }
      this.validityChange.emit(true);
    } else {
      this.selectedId = null;
      this.selectedIdChange.emit(null);
      this.validityChange.emit(false);
    }
  }

  private filterOptions(rawQuery: string): AutocompleteOption[] {
    const query = normalizeForSearch(rawQuery);
    return this.options.filter(
      (o) => normalizeForSearch(o.label).includes(query) || normalizeForSearch(o.subLabel).includes(query),
    );
  }

  private findExactOption(rawText: string): AutocompleteOption | undefined {
    const lowerText = rawText.toLowerCase();
    const normalizedText = normalizeForSearch(rawText);
    return (
      this.options.find((o) => o.label.toLowerCase() === lowerText) ??
      this.options.find((o) => normalizeForSearch(o.label) === normalizedText)
    );
  }

  @HostListener('window:resize')
  onWindowResize() {
    if (this.isOpen) {
      this.updatePosition();
    }
  }

  private updatePosition() {
    if (!this.dropdownEl) return;
    const rect = this.el.nativeElement.getBoundingClientRect();
    const gap = 4;
    const viewportPadding = 8;
    const defaultMaxHeight = 220;

    const spaceBelow = Math.max(0, window.innerHeight - rect.bottom - gap - viewportPadding);
    const spaceAbove = Math.max(0, rect.top - gap - viewportPadding);
    const openAbove = spaceBelow < defaultMaxHeight && spaceAbove > spaceBelow;

    const availableHeight = openAbove ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(80, Math.min(defaultMaxHeight, availableHeight));

    this.renderer.setStyle(this.dropdownEl, 'left', `${rect.left}px`);
    this.renderer.setStyle(this.dropdownEl, 'width', `${rect.width}px`);
    this.renderer.setStyle(this.dropdownEl, 'max-height', `${maxHeight}px`);

    if (openAbove) {
      this.renderer.setStyle(this.dropdownEl, 'top', 'auto');
      this.renderer.setStyle(this.dropdownEl, 'bottom', `${window.innerHeight - rect.top + gap}px`);
    } else {
      this.renderer.setStyle(this.dropdownEl, 'bottom', 'auto');
      this.renderer.setStyle(this.dropdownEl, 'top', `${rect.bottom + gap}px`);
    }
  }

  private createDropdown() {
    this.dropdownEl = this.renderer.createElement('div');
    this.renderer.addClass(this.dropdownEl, 'autocomplete-dropdown-panel');
    if (typeof HTMLElement !== 'undefined' && 'popover' in HTMLElement.prototype) {
      this.renderer.setAttribute(this.dropdownEl, 'popover', 'manual');
    }
    this.renderer.setStyle(this.dropdownEl, 'position', 'fixed');
    this.renderer.setStyle(this.dropdownEl, 'inset', 'auto');
    this.renderer.setStyle(this.dropdownEl, 'margin', '0');
    this.renderer.setStyle(this.dropdownEl, 'padding', '0');
    this.renderer.setStyle(this.dropdownEl, 'box-sizing', 'border-box');
    this.renderer.setStyle(this.dropdownEl, 'z-index', '3000');
    this.renderer.setStyle(this.dropdownEl, 'background', 'var(--glass-dropdown-bg, rgba(15, 23, 42, 0.94))');
    this.renderer.setStyle(this.dropdownEl, 'backdrop-filter', 'blur(20px)');
    this.renderer.setStyle(this.dropdownEl, '-webkit-backdrop-filter', 'blur(20px)');
    this.renderer.setStyle(this.dropdownEl, 'border', '1px solid var(--glass-dropdown-border, rgba(255, 255, 255, 0.12))');
    this.renderer.setStyle(this.dropdownEl, 'border-radius', '8px');
    this.renderer.setStyle(this.dropdownEl, 'max-height', '220px');
    this.renderer.setStyle(this.dropdownEl, 'overflow-y', 'auto');
    this.renderer.setStyle(this.dropdownEl, 'display', 'none');
    this.renderer.setStyle(
      this.dropdownEl,
      'box-shadow',
      'var(--glass-dropdown-shadow, 0 20px 45px -10px rgba(0, 0, 0, 0.65))',
    );

    this.renderer.appendChild(document.body, this.dropdownEl);
  }

  private renderDropdown() {
    if (!this.dropdownEl) return;

    while (this.dropdownEl.firstChild) {
      this.dropdownEl.removeChild(this.dropdownEl.firstChild);
    }

    if (this.filteredOptions.length === 0) {
      const emptyItem = this.renderer.createElement('div');
      this.renderer.addClass(emptyItem, 'autocomplete-empty-item');
      this.renderer.setStyle(emptyItem, 'padding', '10px 14px');
      this.renderer.setStyle(emptyItem, 'font-size', '0.82rem');
      this.renderer.setStyle(emptyItem, 'color', 'var(--text-muted, #94a3b8)');
      emptyItem.textContent = 'No matching product found';
      this.renderer.appendChild(this.dropdownEl, emptyItem);
    } else {
      this.filteredOptions.forEach((opt, idx) => {
        const item = this.renderer.createElement('div');
        this.renderer.addClass(item, 'autocomplete-option-item');
        this.renderer.setAttribute(item, 'data-index', idx.toString());
        this.renderer.setStyle(item, 'padding', '9px 14px');
        this.renderer.setStyle(item, 'cursor', 'pointer');
        this.renderer.setStyle(item, 'font-size', '0.86rem');
        this.renderer.setStyle(item, 'color', 'var(--text-primary, #f8fafc)');
        this.renderer.setStyle(item, 'border-bottom', '1px solid var(--glass-border-subtle, rgba(255, 255, 255, 0.05))');
        this.renderer.setStyle(item, 'transition', 'background-color 0.12s ease');

        item.addEventListener('mouseenter', () => {
          this.activeIndex = idx;
          this.updateActiveHighlight();
        });

        item.textContent = opt.label;

        item.addEventListener('mousedown', (e: MouseEvent) => {
          e.preventDefault();
          this.selectOption(opt);
        });

        this.renderer.appendChild(this.dropdownEl, item);
      });
    }

    this.updatePosition();
    this.isOpen = true;
    this.renderer.setStyle(this.dropdownEl, 'display', 'block');
    this.showPopoverIfSupported();
    this.updateActiveHighlight();
  }

  private showPopoverIfSupported() {
    const el = this.dropdownEl as (HTMLElement & { showPopover?: () => void }) | null;
    if (el && typeof el.showPopover === 'function') {
      try {
        if (!el.matches(':popover-open')) {
          el.showPopover();
        }
      } catch {
        // Ignore if popover API is unavailable or element is detached
      }
    }
  }

  private hidePopoverIfSupported() {
    const el = this.dropdownEl as (HTMLElement & { hidePopover?: () => void }) | null;
    if (el && typeof el.hidePopover === 'function') {
      try {
        if (el.matches(':popover-open')) {
          el.hidePopover();
        }
      } catch {
        // Ignore if popover API is unavailable or element is detached
      }
    }
  }

  private updateActiveHighlight() {
    if (!this.dropdownEl) return;
    const items = this.dropdownEl.querySelectorAll('.autocomplete-option-item');
    items.forEach((item, idx) => {
      const htmlItem = item as HTMLElement;
      if (idx === this.activeIndex) {
        this.renderer.setStyle(htmlItem, 'background-color', 'var(--primary-light, rgba(16, 185, 129, 0.2))');
        this.renderer.setStyle(htmlItem, 'color', 'var(--primary, #10b981)');
        if (typeof htmlItem.scrollIntoView === 'function') {
          htmlItem.scrollIntoView({ block: 'nearest' });
        }
      } else {
        this.renderer.setStyle(htmlItem, 'background-color', 'transparent');
        this.renderer.setStyle(htmlItem, 'color', 'var(--text-primary, #f8fafc)');
      }
    });
  }

  private selectOption(opt: AutocompleteOption) {
    this.el.nativeElement.value = opt.label;
    this.selectedId = opt.id;
    this.selectedIdChange.emit(opt.id);
    this.validityChange.emit(true);
    this.closeDropdown();
  }

  private closeDropdown() {
    this.isOpen = false;
    this.activeIndex = -1;
    if (this.dropdownEl) {
      this.hidePopoverIfSupported();
      this.renderer.setStyle(this.dropdownEl, 'display', 'none');
    }
  }
}
