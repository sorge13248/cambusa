import '../load-env.js';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { BackupService } from '../services/backup.service.js';

async function run(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['log', 'warn', 'error'],
  });

  try {
    const backupService = app.get(BackupService);
    const result = await backupService.runBackup('manual');
    console.log(
      `Manual backup created: ${result.filePath} (${result.sizeBytes} bytes, uploadsIncluded=${result.uploadsIncluded})`,
    );
    if (result.prunedFiles.length > 0) {
      console.log(`Pruned old backups: ${result.prunedFiles.join(', ')}`);
    }
  } finally {
    await app.close();
  }
}

run().catch((err) => {
  console.error('Manual backup failed:', err);
  process.exit(1);
});
