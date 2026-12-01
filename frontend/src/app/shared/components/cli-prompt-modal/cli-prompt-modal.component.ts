import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LucideX } from '@lucide/angular';
import { CliPromptAnswerValue, CliPromptDefinition, CliPromptOption } from '../../../core/models.js';

export interface CliPromptModalData {
  prompt: CliPromptDefinition;
  contextLines?: string[];
  stepIndex?: number;
  totalSteps?: number;
}

@Component({
  selector: 'app-cli-prompt-modal',
  standalone: true,
  imports: [CommonModule, LucideX],
  templateUrl: './cli-prompt-modal.component.html',
  styleUrl: './cli-prompt-modal.component.scss',
})
export class CliPromptModalComponent {
  readonly data = inject<CliPromptModalData>(DIALOG_DATA);
  private readonly dialogRef = inject(DialogRef<CliPromptAnswerValue | undefined>);

  selectOption(option: CliPromptOption): void {
    this.dialogRef.close(option.value);
  }

  dismiss(): void {
    this.dialogRef.close(undefined);
  }
}
