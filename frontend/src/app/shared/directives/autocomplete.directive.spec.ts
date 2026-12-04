import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { AutocompleteDirective, AutocompleteOption } from './autocomplete.directive.js';

@Component({
  standalone: true,
  imports: [AutocompleteDirective],
  template: `
    <input
      type="text"
      [appAutocomplete]="options()"
      [(selectedId)]="selectedId"
      (validityChange)="onValidityChange($event)"
    />
  `,
})
class TestHostComponent {
  options = signal<AutocompleteOption[]>([
    { id: '1', label: 'Apple' },
    { id: '2', label: 'Banana' },
    { id: '3', label: 'Orange' },
  ]);
  selectedId: string | null = null;
  isValid = true;

  onValidityChange(valid: boolean) {
    this.isValid = valid;
  }
}

describe('AutocompleteDirective', () => {
  let fixture: ComponentFixture<TestHostComponent>;
  let host: TestHostComponent;
  let inputEl: HTMLInputElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TestHostComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(TestHostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
    inputEl = fixture.nativeElement.querySelector('input');
  });

  afterEach(() => {
    // Clean up any dropdown panels appended to body
    document.querySelectorAll('.autocomplete-dropdown-panel').forEach((el) => el.remove());
  });

  it('should initialize and attach input', () => {
    expect(inputEl).toBeTruthy();
  });

  it('should filter options on input and open dropdown in document.body', () => {
    inputEl.value = 'app';
    inputEl.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const panel = document.querySelector('.autocomplete-dropdown-panel') as HTMLElement;
    expect(panel).toBeTruthy();
    expect(panel.style.display).toBe('block');

    const options = panel.querySelectorAll('.autocomplete-option-item');
    expect(options.length).toBe(1);
    expect(options[0].textContent).toContain('Apple');
  });

  it('should navigate options with ArrowDown and ArrowUp and select with Enter', () => {
    inputEl.dispatchEvent(new Event('focus'));
    fixture.detectChanges();

    const panel = document.querySelector('.autocomplete-dropdown-panel') as HTMLElement;
    expect(panel).toBeTruthy();

    // Arrow down to first option ('Apple')
    inputEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    fixture.detectChanges();

    // Arrow down to second option ('Banana')
    inputEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    fixture.detectChanges();

    // Press Enter to select
    inputEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    fixture.detectChanges();

    expect(host.selectedId).toBe('2');
    expect(inputEl.value).toBe('Banana');
    expect(panel.style.display).toBe('none');
  });

  it('should close on Escape', () => {
    inputEl.dispatchEvent(new Event('focus'));
    fixture.detectChanges();

    const panel = document.querySelector('.autocomplete-dropdown-panel') as HTMLElement;
    expect(panel.style.display).toBe('block');

    inputEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();

    expect(panel.style.display).toBe('none');
  });

  it('should filter and exact-match accented options with unaccented queries', () => {
    host.options.set([
      { id: '1', label: 'Purè fatto in casa', subLabel: 'Contornì' },
      { id: '2', label: 'Banana' },
    ]);
    fixture.detectChanges();

    inputEl.value = 'pure fatto';
    inputEl.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const panel = document.querySelector('.autocomplete-dropdown-panel') as HTMLElement;
    const options = panel.querySelectorAll('.autocomplete-option-item');
    expect(options.length).toBe(1);
    expect(options[0].textContent).toContain('Purè fatto in casa');

    // Exact match without accent
    inputEl.value = 'pure fatto in casa';
    inputEl.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(host.selectedId).toBe('1');
    expect(host.isValid).toBe(true);
  });

  it('should append dropdown to document.body with fixed positioning and flip above when near bottom', () => {
    const originalInnerHeight = window.innerHeight;
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 400 });

    inputEl.getBoundingClientRect = () =>
      ({
        top: 320,
        bottom: 360,
        left: 40,
        right: 340,
        width: 300,
        height: 40,
        x: 40,
        y: 320,
        toJSON: () => ({}),
      }) as DOMRect;

    inputEl.dispatchEvent(new Event('focus'));
    fixture.detectChanges();

    const panel = document.querySelector('.autocomplete-dropdown-panel') as HTMLElement;
    expect(panel.parentElement).toBe(document.body);
    expect(panel.style.position).toBe('fixed');
    expect(panel.style.left).toBe('40px');
    expect(panel.style.width).toBe('300px');
    expect(panel.style.top).toBe('auto');
    expect(panel.style.bottom).toBe('84px');

    Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalInnerHeight });
  });
});
