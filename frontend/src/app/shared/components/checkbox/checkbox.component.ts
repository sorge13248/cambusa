import { CommonModule } from '@angular/common';
import { Component, forwardRef, input, model, output, signal } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { LucideCheck } from '@lucide/angular';

@Component({
  selector: 'app-checkbox',
  standalone: true,
  imports: [CommonModule, LucideCheck],
  templateUrl: './checkbox.component.html',
  styleUrl: './checkbox.component.scss',
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => CheckboxComponent),
      multi: true,
    },
  ],
})
export class CheckboxComponent implements ControlValueAccessor {
  readonly inputId = input<string | undefined>(undefined);
  readonly label = input<string>('');
  readonly hint = input<string>('');
  readonly ariaLabel = input<string | undefined>(undefined);
  readonly disabled = input<boolean>(false);

  readonly checked = model<boolean>(false);
  readonly changed = output<boolean>();

  private readonly cvaDisabled = signal<boolean>(false);
  private onChange: (val: boolean) => void = () => {};
  private onTouched: () => void = () => {};

  isDisabled(): boolean {
    return this.disabled() || this.cvaDisabled();
  }

  writeValue(value: boolean | null | undefined): void {
    this.checked.set(Boolean(value));
  }

  registerOnChange(fn: (val: boolean) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.cvaDisabled.set(isDisabled);
  }

  onNativeChange(event: Event): void {
    if (this.isDisabled()) return;
    const next = Boolean((event.target as HTMLInputElement | null)?.checked);
    this.checked.set(next);
    this.onChange(next);
    this.onTouched();
    this.changed.emit(next);
  }
}
