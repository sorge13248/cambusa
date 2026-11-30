import { CliPromptCommand, CliPromptDefinition } from './prompt.types.js';
import { RESTORE_PROMPTS } from './restore.prompts.js';

export * from './prompt.types.js';
export { RESTORE_PROMPTS } from './restore.prompts.js';

export const CLI_PROMPTS_REGISTRY: Record<CliPromptCommand, CliPromptDefinition[]> = {
  restore: RESTORE_PROMPTS,
};

export function getPromptsForCommand(command: string): CliPromptDefinition[] | null {
  if (Object.prototype.hasOwnProperty.call(CLI_PROMPTS_REGISTRY, command)) {
    return CLI_PROMPTS_REGISTRY[command as CliPromptCommand];
  }
  return null;
}
