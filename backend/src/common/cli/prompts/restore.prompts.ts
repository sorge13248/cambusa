import { CliPromptDefinition } from './prompt.types.js';

export const RESTORE_PROMPTS: CliPromptDefinition[] = [
  {
    id: 'restore_confirm',
    command: 'restore',
    title: 'Confirm System Restore',
    question: 'Proceed with restore?',
    warning: 'This operation will overwrite the current database and uploads.',
    type: 'confirm',
    abortOnValue: false,
    options: [
      {
        id: 'proceed',
        label: 'Proceed with Restore',
        cliTokens: ['y', 'yes'],
        value: true,
        variant: 'danger',
      },
      {
        id: 'cancel',
        label: 'Cancel',
        cliTokens: ['n', 'no'],
        value: false,
        variant: 'secondary',
        isDefault: true,
      },
    ],
  },
  {
    id: 'restore_safety_backup',
    command: 'restore',
    title: 'Pre-Restore Safety Backup',
    question: 'Create a full pre-restore backup (.pre-restore.zip) before restoring?',
    type: 'confirm',
    options: [
      {
        id: 'create',
        label: 'Create Safety Backup',
        cliTokens: ['y', 'yes'],
        value: true,
        variant: 'primary',
        isDefault: true,
      },
      {
        id: 'skip',
        label: 'Skip Safety Backup',
        cliTokens: ['n', 'no'],
        value: false,
        variant: 'secondary',
      },
    ],
  },
];
