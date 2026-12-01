import { createInterface } from 'node:readline/promises';
import { CliPromptAnswerValue, CliPromptDefinition, CliPromptOption } from './prompts/prompt.types.js';

export interface CliPromptSequenceOptions {
  skipPromptIds?: Set<string>;
  defaultOverrides?: Record<string, CliPromptAnswerValue>;
  isInteractive?: boolean;
  askLine?: (questionText: string) => Promise<string>;
  log?: (message: string) => void;
}

export interface CliPromptSequenceResult {
  cancelled: boolean;
  answers: Record<string, CliPromptAnswerValue>;
}

function getDefaultOption(prompt: CliPromptDefinition): CliPromptOption {
  return prompt.options.find((opt) => opt.isDefault) ?? prompt.options[0];
}

function formatPromptSuffix(prompt: CliPromptDefinition): string {
  if (prompt.type === 'confirm') {
    const yesOpt = prompt.options.find((opt) => opt.value === true);
    const noOpt = prompt.options.find((opt) => opt.value === false);
    if (yesOpt && noOpt) {
      return yesOpt.isDefault ? '[Y/n]' : '[y/N]';
    }
  }
  const choices = prompt.options
    .map((opt) => {
      const token = opt.cliTokens[0] ?? opt.id;
      return opt.isDefault ? token.toUpperCase() : token.toLowerCase();
    })
    .join('/');
  return `[${choices}]`;
}

export function resolveOptionFromInput(
  prompt: CliPromptDefinition,
  rawInput: string,
): CliPromptOption | null {
  const normalized = rawInput.trim().toLowerCase();
  if (!normalized) {
    return getDefaultOption(prompt);
  }
  return (
    prompt.options.find((opt) =>
      opt.cliTokens.some((token) => token.toLowerCase() === normalized),
    ) ?? null
  );
}

export async function runCliPromptSequence(
  prompts: CliPromptDefinition[],
  options: CliPromptSequenceOptions = {},
): Promise<CliPromptSequenceResult> {
  const answers: Record<string, CliPromptAnswerValue> = {};
  const isInteractive = options.isInteractive ?? Boolean(process.stdin.isTTY);
  const log = options.log ?? ((msg: string) => console.log(msg));

  let rl: ReturnType<typeof createInterface> | null = null;
  const askLine =
    options.askLine ??
    (async (questionText: string) => {
      if (!rl) {
        rl = createInterface({
          input: process.stdin,
          output: process.stdout,
        });
      }
      return rl.question(questionText);
    });

  try {
    for (const prompt of prompts) {
      if (options.skipPromptIds?.has(prompt.id)) {
        if (options.defaultOverrides && prompt.id in options.defaultOverrides) {
          answers[prompt.id] = options.defaultOverrides[prompt.id];
        } else {
          answers[prompt.id] = getDefaultOption(prompt).value;
        }
        continue;
      }

      if (prompt.warning) {
        log(`Warning: ${prompt.warning}`);
      }

      let selectedOption: CliPromptOption;
      if (!isInteractive) {
        selectedOption = getDefaultOption(prompt);
      } else {
        const suffix = formatPromptSuffix(prompt);
        const raw = await askLine(`${prompt.question} ${suffix} `);
        selectedOption = resolveOptionFromInput(prompt, raw) ?? getDefaultOption(prompt);
      }

      answers[prompt.id] = selectedOption.value;

      if (prompt.abortOnValue !== undefined && selectedOption.value === prompt.abortOnValue) {
        return { cancelled: true, answers };
      }
    }

    return { cancelled: false, answers };
  } finally {
    if (rl) {
      (rl as ReturnType<typeof createInterface>).close();
    }
  }
}
