import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { describe, expect, it, vi } from 'vitest';
import { CliPromptModalComponent, CliPromptModalData } from './cli-prompt-modal.component.js';

describe('CliPromptModalComponent', () => {
  it('renders prompt question, warning, and closes with selected option value', () => {
    const closeSpy = vi.fn();
    const modalData: CliPromptModalData = {
      prompt: {
        id: 'restore_confirm',
        command: 'restore',
        title: 'Confirm System Restore',
        question: 'Proceed with restore?',
        warning: 'This operation will overwrite the current database and uploads.',
        type: 'confirm',
        abortOnValue: false,
        options: [
          { id: 'proceed', label: 'Proceed with Restore', cliTokens: ['y'], value: true, variant: 'danger' },
          { id: 'cancel', label: 'Cancel', cliTokens: ['n'], value: false, variant: 'secondary', isDefault: true },
        ],
      },
      contextLines: ['Archive: test.zip'],
      stepIndex: 0,
      totalSteps: 2,
    };

    TestBed.configureTestingModule({
      imports: [CliPromptModalComponent],
      providers: [
        { provide: DIALOG_DATA, useValue: modalData },
        { provide: DialogRef, useValue: { close: closeSpy } },
      ],
    });

    const fixture: ComponentFixture<CliPromptModalComponent> = TestBed.createComponent(CliPromptModalComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Confirm System Restore');
    expect(el.textContent).toContain('Proceed with restore?');
    expect(el.textContent).toContain('This operation will overwrite the current database and uploads.');
    expect(el.textContent).toContain('Archive: test.zip');

    const buttons = el.querySelectorAll('button');
    expect(buttons).toHaveLength(3);
    buttons[0].click();
    expect(closeSpy).toHaveBeenCalledWith(undefined);
    buttons[1].click();
    expect(closeSpy).toHaveBeenCalledWith(true);
  });
});
