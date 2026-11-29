#!/usr/bin/env node
import './load-env.js';
import 'reflect-metadata';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { createCliDataSource } from './cli/cli-context.js';
import { RestoreService } from './cli/restore.service.js';
import { UserAdminService } from './cli/user-admin.service.js';
import { resolveDatabasePath, resolveUploadsDir } from './load-env.js';
import { BackupService } from './services/backup.service.js';
import { MaintenanceService } from './services/maintenance.service.js';

function printHelp(): void {
  console.log(`Cambusa Management CLI

Usage:
  cambusa <command> [options]

Commands:
  backup [--output <path>] [--no-prune]
      Create a point-in-time .zip backup of the SQLite database and uploads.

  restore <zip-path> [--yes | -y] [--no-safety-backup]
      Restore the database and uploads from a Cambusa .zip backup archive.
      Activates cross-process Maintenance Mode during restore and signals any
      running Cambusa backend to restart automatically upon completion.

  user list
      List all users in the database and their admin status.

  user make-admin <identifier>
      Grant database-level admin status (isAdmin = true) to a user
      matched by UUID, email, or OIDC subject.

  user revoke-admin <identifier>
      Revoke database-level admin status (isAdmin = false) from a user
      matched by UUID, email, or OIDC subject.

Options:
  -h, --help      Show this help message
`);
}

async function confirmPrompt(question: string, defaultYes = false): Promise<boolean> {
  if (!process.stdin.isTTY) {
    return defaultYes;
  }
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    const suffix = defaultYes ? '[Y/n]' : '[y/N]';
    const answer = await rl.question(`${question} ${suffix} `);
    const normalized = answer.trim().toLowerCase();
    if (!normalized) {
      return defaultYes;
    }
    return normalized === 'y' || normalized === 'yes';
  } finally {
    rl.close();
  }
}

async function handleBackup(args: string[]): Promise<void> {
  const parsed = parseArgs({
    args,
    options: {
      output: { type: 'string', short: 'o' },
      'no-prune': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
    allowPositionals: false,
  });

  if (parsed.values.help) {
    printHelp();
    return;
  }

  const dataSource = await createCliDataSource();
  try {
    const backupService = new BackupService(new MaintenanceService(), dataSource);
    const result = await backupService.runBackup('manual', {
      outputPath: parsed.values.output,
      prune: parsed.values['no-prune'] ? false : undefined,
    });

    console.log(
      `Backup created: ${result.filePath} (${result.sizeBytes} bytes, uploadsIncluded=${result.uploadsIncluded})`,
    );
    if (result.prunedFiles.length > 0) {
      console.log(`Pruned old backups: ${result.prunedFiles.join(', ')}`);
    }
  } finally {
    await dataSource.destroy();
  }
}

async function handleRestore(args: string[]): Promise<void> {
  const parsed = parseArgs({
    args,
    options: {
      yes: { type: 'boolean', short: 'y', default: false },
      'no-safety-backup': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
    allowPositionals: true,
  });

  if (parsed.values.help) {
    printHelp();
    return;
  }

  const zipPath = parsed.positionals[0];
  if (!zipPath) {
    throw new Error('Missing <zip-path>. Usage: cambusa restore <zip-path> [--yes] [--no-safety-backup]');
  }

  const dbPath = resolveDatabasePath();
  const uploadsDir = resolveUploadsDir();
  let createSafetyBackup = !parsed.values['no-safety-backup'];

  if (!parsed.values.yes) {
    console.log(`Target database: ${dbPath}`);
    console.log(`Target uploads:  ${uploadsDir}`);
    console.log('Warning: This operation will overwrite the current database and uploads.');
    const confirmed = await confirmPrompt('Proceed with restore?');
    if (!confirmed) {
      console.log('Restore cancelled.');
      return;
    }

    if (createSafetyBackup) {
      createSafetyBackup = await confirmPrompt(
        'Create a full pre-restore backup (.pre-restore.zip) before restoring?',
        true,
      );
    }
  }

  const restoreService = new RestoreService();
  const result = await restoreService.restore(zipPath, {
    safetyBackup: createSafetyBackup,
  });

  console.log(`Database restored: ${result.restoredDbPath}`);
  console.log(
    result.uploadsRestored
      ? `Uploads restored:  ${result.restoredUploadsDir}`
      : 'Uploads:           not included in archive (unchanged)',
  );
  if (result.safetyBackupPath) {
    console.log(`Pre-restore backup: ${result.safetyBackupPath}`);
  }
  console.log('Restore complete. If a Cambusa backend server is running, it will restart automatically.');
}

async function handleUser(args: string[]): Promise<void> {
  const subcommand = args[0];
  const rest = args.slice(1);

  if (!subcommand || subcommand === '--help' || subcommand === '-h') {
    printHelp();
    return;
  }

  const dataSource = await createCliDataSource();
  try {
    const userAdminService = new UserAdminService(dataSource);

    if (subcommand === 'list') {
      const users = await userAdminService.listUsers();
      if (users.length === 0) {
        console.log('No users found in the database.');
        return;
      }
      console.table(
        users.map((u) => ({
          id: u.id,
          email: u.email ?? '(none)',
          displayName: u.displayName,
          subject: u.subject,
          isAdmin: u.isAdmin,
        })),
      );
      return;
    }

    if (subcommand === 'make-admin' || subcommand === 'revoke-admin') {
      const identifier = rest[0];
      if (!identifier) {
        throw new Error(`Missing <identifier>. Usage: cambusa user ${subcommand} <id|email|subject>`);
      }
      const makeAdmin = subcommand === 'make-admin';
      const updated = await userAdminService.setAdminStatus(identifier, makeAdmin);
      console.log(
        `User "${updated.displayName}" (${updated.email ?? updated.id}) isAdmin set to ${String(updated.isAdmin)}.`,
      );
      return;
    }

    throw new Error(`Unknown user subcommand: ${subcommand}`);
  } finally {
    await dataSource.destroy();
  }
}

async function main(): Promise<void> {
  const rawArgs = process.argv.slice(2);
  const command = rawArgs[0];

  if (!command || command === '--help' || command === '-h') {
    printHelp();
    return;
  }

  const subArgs = rawArgs.slice(1);

  switch (command) {
    case 'backup':
      await handleBackup(subArgs);
      break;
    case 'restore':
      await handleRestore(subArgs);
      break;
    case 'user':
      await handleUser(subArgs);
      break;
    default:
      throw new Error(`Unknown command: ${command}. Run "cambusa --help" for usage.`);
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`Error: ${message}`);
  process.exit(1);
});
