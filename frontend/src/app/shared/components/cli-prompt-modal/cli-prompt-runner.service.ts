import { Dialog } from '@angular/cdk/dialog';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { CliPromptAnswerValue, CliPromptDefinition } from '../../../core/models.js';
import { CliPromptModalComponent, CliPromptModalData } from './cli-prompt-modal.component.js';

export interface FrontendPromptSequenceResult {
  cancelled: boolean;
  answers: Record<string, CliPromptAnswerValue>;
}

@Injectable({ providedIn: 'root' })
export class CliPromptRunnerService {
  private readonly dialog = inject(Dialog);

  async runPromptSequence(
    prompts: CliPromptDefinition[],
    contextLines?: string[],
  ): Promise<FrontendPromptSequenceResult> {
    const answers: Record<string, CliPromptAnswerValue> = {};

    for (let i = 0; i < prompts.length; i++) {
      const prompt = prompts[i];
      const ref = this.dialog.open<CliPromptAnswerValue | undefined, CliPromptModalData>(
        CliPromptModalComponent,
        {
          data: {
            prompt,
            contextLines,
            stepIndex: i,
            totalSteps: prompts.length,
          },
        },
      );

      const value = await firstValueFrom(ref.closed);
      if (value === undefined) {
        return { cancelled: true, answers };
      }

      answers[prompt.id] = value;

      if (prompt.abortOnValue !== undefined && value === prompt.abortOnValue) {
        return { cancelled: true, answers };
      }
    }

    return { cancelled: false, answers };
  }
}
