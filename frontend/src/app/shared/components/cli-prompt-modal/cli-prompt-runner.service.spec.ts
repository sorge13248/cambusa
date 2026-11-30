import { Dialog } from '@angular/cdk/dialog';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { CliPromptDefinition } from '../../../core/models.js';
import { CliPromptRunnerService } from './cli-prompt-runner.service.js';

describe('CliPromptRunnerService', () => {
  const samplePrompts: CliPromptDefinition[] = [
    {
      id: 'confirm',
      command: 'restore',
      title: 'Confirm',
      question: 'Proceed?',
      type: 'confirm',
      abortOnValue: false,
      options: [
        { id: 'yes', label: 'Yes', cliTokens: ['y'], value: true },
        { id: 'no', label: 'No', cliTokens: ['n'], value: false },
      ],
    },
    {
      id: 'safety',
      command: 'restore',
      title: 'Safety',
      question: 'Create safety backup?',
      type: 'confirm',
      options: [
        { id: 'yes', label: 'Yes', cliTokens: ['y'], value: true },
        { id: 'no', label: 'No', cliTokens: ['n'], value: false },
      ],
    },
  ];

  it('cancels early when abortOnValue is returned', async () => {
    const openSpy = vi.fn().mockReturnValue({ closed: of(false) });

    TestBed.configureTestingModule({
      providers: [{ provide: Dialog, useValue: { open: openSpy } }],
    });

    const runner = TestBed.inject(CliPromptRunnerService);
    const result = await runner.runPromptSequence(samplePrompts);

    expect(result.cancelled).toBe(true);
    expect(openSpy).toHaveBeenCalledTimes(1);
  });

  it('collects all answers when proceeding through all prompts', async () => {
    const openSpy = vi
      .fn()
      .mockReturnValueOnce({ closed: of(true) })
      .mockReturnValueOnce({ closed: of(false) });

    TestBed.configureTestingModule({
      providers: [{ provide: Dialog, useValue: { open: openSpy } }],
    });

    const runner = TestBed.inject(CliPromptRunnerService);
    const result = await runner.runPromptSequence(samplePrompts, ['File: test.zip']);

    expect(result.cancelled).toBe(false);
    expect(result.answers).toEqual({ confirm: true, safety: false });
    expect(openSpy).toHaveBeenCalledTimes(2);
  });
});
