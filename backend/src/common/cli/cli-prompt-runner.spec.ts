import { describe, expect, it } from 'vitest';
import { runCliPromptSequence } from './cli-prompt-runner.js';
import { getPromptsForCommand, RESTORE_PROMPTS } from './prompts/index.js';

describe('CLI Prompt Registry & Runner', () => {
  it('returns restore prompts from registry and null for unknown commands', () => {
    expect(getPromptsForCommand('restore')).toEqual(RESTORE_PROMPTS);
    expect(getPromptsForCommand('non-existent')).toBeNull();
  });

  it('aborts sequence when abortOnValue is selected', async () => {
    const prompts = getPromptsForCommand('restore')!;
    const asked: string[] = [];

    const result = await runCliPromptSequence(prompts, {
      isInteractive: true,
      askLine: async (q) => {
        asked.push(q);
        return 'n';
      },
      log: () => {},
    });

    expect(result.cancelled).toBe(true);
    expect(result.answers['restore_confirm']).toBe(false);
    expect(asked).toHaveLength(1);
  });

  it('collects all answers when proceeding with defaults', async () => {
    const prompts = getPromptsForCommand('restore')!;
    const responses = ['y', ''];

    const result = await runCliPromptSequence(prompts, {
      isInteractive: true,
      askLine: async () => responses.shift() ?? '',
      log: () => {},
    });

    expect(result.cancelled).toBe(false);
    expect(result.answers).toEqual({
      restore_confirm: true,
      restore_safety_backup: true,
    });
  });

  it('respects skipPromptIds and defaultOverrides', async () => {
    const prompts = getPromptsForCommand('restore')!;

    const result = await runCliPromptSequence(prompts, {
      isInteractive: true,
      skipPromptIds: new Set(['restore_safety_backup']),
      defaultOverrides: { restore_safety_backup: false },
      askLine: async () => 'yes',
      log: () => {},
    });

    expect(result.cancelled).toBe(false);
    expect(result.answers).toEqual({
      restore_confirm: true,
      restore_safety_backup: false,
    });
  });
});
