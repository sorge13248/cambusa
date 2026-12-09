import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CheckboxComponent } from './checkbox.component.js';

describe('CheckboxComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CheckboxComponent],
    }).compileComponents();
  });

  it('toggles checked state and notifies ControlValueAccessor and changed output', () => {
    const fixture = TestBed.createComponent(CheckboxComponent);
    fixture.componentRef.setInput('label', 'Enable alerts');
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    const cvaSpy = vi.fn();
    const changedSpy = vi.fn();
    comp.registerOnChange(cvaSpy);
    comp.changed.subscribe(changedSpy);

    const inputEl = fixture.nativeElement.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(inputEl.checked).toBe(false);

    inputEl.checked = true;
    inputEl.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(comp.checked()).toBe(true);
    expect(cvaSpy).toHaveBeenCalledWith(true);
    expect(changedSpy).toHaveBeenCalledWith(true);
  });

  it('ignores changes when disabled', () => {
    const fixture = TestBed.createComponent(CheckboxComponent);
    fixture.componentRef.setInput('disabled', true);
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    const changedSpy = vi.fn();
    comp.changed.subscribe(changedSpy);

    const inputEl = fixture.nativeElement.querySelector('input[type="checkbox"]') as HTMLInputElement;
    inputEl.checked = true;
    inputEl.dispatchEvent(new Event('change'));
    expect(comp.checked()).toBe(false);
    expect(changedSpy).not.toHaveBeenCalled();
  });
});
