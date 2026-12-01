export type CliPromptCommand = 'restore';

export type CliPromptAnswerValue = boolean | string;

export interface CliPromptOption {
  id: string;
  label: string;
  cliTokens: string[];
  value: CliPromptAnswerValue;
  variant?: 'primary' | 'secondary' | 'danger';
  isDefault?: boolean;
}

export interface CliPromptDefinition {
  id: string;
  command: CliPromptCommand;
  title: string;
  question: string;
  warning?: string;
  type: 'confirm' | 'choice';
  options: CliPromptOption[];
  abortOnValue?: CliPromptAnswerValue;
}
