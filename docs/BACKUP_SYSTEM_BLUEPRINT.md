# Portable Automated Backup & Maintenance Mode Blueprint

> **Purpose**: This specification is a self-contained, technology-adaptable blueprint designed so an AI coding assistant can replicate the exact automated backup and maintenance-mode architecture in **Dressly** (or any other web application) with 100% behavioral parity.

---

## 1. System Overview & Core Invariants

The backup system protects data consistency during scheduled physical backups by placing the application into **Maintenance Mode** *before* any file or database snapshot is taken, creating an atomic timestamped `.zip` archive of both the database and uploaded files inside the shared persistent storage directory, and automatically restoring normal operation once the archive is finalized.

### Non-Negotiable Invariants
1. **Lock Before Read**: Maintenance mode MUST be enabled *before* the database snapshot or file copy begins, followed by a brief grace period (default `500ms`) for in-flight HTTP handlers to finish.
2. **Global API Guard**: While maintenance mode is active, a global guard/middleware MUST reject all API requests with HTTP `503 Service Unavailable`, header `Retry-After: <seconds>`, and JSON body `{ statusCode: 503, error: "Service Unavailable", code: "MAINTENANCE_MODE", message: "...", retryAfterSeconds: <N>, startedAt: "<ISO>" }`.
3. **Whitelisted Probes (`@BypassMaintenance`)**:
   - `GET /health` MUST continue returning HTTP `200 OK` (including `"maintenance": true|false`) so Docker/orchestrator healthchecks never kill or restart the container mid-backup.
   - `GET /api/maintenance/status` MUST bypass the maintenance guard and return `Cache-Control: no-store` with `{ maintenance: boolean, startedAt: string | null, reason: string | null, retryAfterSeconds: number }`.
4. **Guaranteed Recovery (`try / finally`)**: Maintenance mode MUST be disabled in a `finally` block so that even if archival fails (disk full, permission error, missing directory), the application never remains stuck in maintenance mode.
5. **Concurrency Lock**: Overlapping backup runs (e.g., a slow backup colliding with the next cron tick) MUST be prevented with an in-memory `isRunning` mutex.
6. **Atomic Archive Creation**: Archives MUST be streamed to a hidden temporary file (`.<app>-backup-<timestamp>.zip.tmp`) and atomically renamed to `<app>-backup-<timestamp>.zip` only after the ZIP stream closes cleanly.
7. **Co-located Storage**: By default, backups are saved in the **same parent directory** as the database and uploads (e.g. `/app/data` in Docker), so existing mapped Docker volumes expose backups automatically without extra volume mounts.
8. **Database Consistency**:
   - **SQLite (WAL mode)**: Execute `PRAGMA wal_checkpoint(TRUNCATE)` and use the driver's online `.backup(tempDbPath)` API (e.g., `better-sqlite3` `.backup()`), never a raw `cp` of the `.sqlite` file alone.
   - **PostgreSQL / MySQL (if Dressly uses a server DB)**: Run `pg_dump --format=custom` or `mysqldump --single-transaction` into a temporary file, then include that dump file in the ZIP archive.

---

## 2. Environment Variables (`.env`)

| Variable | Default | Description |
| :--- | :--- | :--- |
| `BACKUP_ENABLED` | `false` | Set to `true` to activate the cron scheduler on startup. |
| `BACKUP_CRON` | `"0 3 * * *"` | Standard 5-field (or 6-field) cron expression. |
| `BACKUP_TZ` | `UTC` | IANA timezone for evaluating `BACKUP_CRON`. |
| `BACKUP_RETENTION_COUNT` | `7` | Number of most recent `.zip` backups to keep (`0` = keep all indefinitely). |
| `BACKUP_DIR` | *(parent dir of DB)* | Optional override for backup destination directory. |
| `BACKUP_GRACE_MS` | `500` | Milliseconds to wait after enabling maintenance mode before taking the DB snapshot. |

---

## 3. Sequence of Operations

```text
Cron Tick (or Manual CLI)
  │
  ├─► [1] Check `isRunning` mutex (abort/skip if already running)
  ├─► [2] MaintenanceService.enable("Scheduled backup in progress")
  │         └─► Global Guard now returns 503 MAINTENANCE_MODE on all /api/*
  ├─► [3] Wait `BACKUP_GRACE_MS` (500ms) for in-flight requests
  ├─► [4] Create temp directory in `os.tmpdir()`
  ├─► [5] Create consistent DB snapshot inside temp directory
  ├─► [6] Stream ZIP to `<BACKUP_DIR>/.<app>-backup-YYYY-MM-DD_HH-mm-ss.zip.tmp`
  │         ├─ <db-snapshot-file>
  │         ├─ uploads/ (if uploads directory exists)
  │         └─ metadata.json ({ app, appVersion, trigger, createdAt, databaseFile, uploadsIncluded })
  ├─► [7] Close ZIP stream & atomically rename `.tmp` -> `.zip`
  ├─► [8] Prune oldest `<app>-backup-*.zip` files exceeding `BACKUP_RETENTION_COUNT`
  └─► [9] finally:
            ├─ Delete temp DB snapshot directory & any leftover `.tmp` file
            ├─ MaintenanceService.disable()
            └─ Release `isRunning` mutex
```

---

## 4. Backend Implementation Contract

### 4.1 `MaintenanceService` (Singleton)
Holds in-memory state and also supports cross-process lockfiles (`.cambusa-maintenance.lock` next to `DB_PATH`) for external CLI operations such as `restore`:
- `isActive(): boolean` — checks both in-memory `active` state and `.cambusa-maintenance.lock`.
- `enable(reason?: string): void` — sets `active = true`, `startedAt = new Date().toISOString()`, `reason`.
- `disable(): void` — sets `active = false`, `startedAt = null`, `reason = null`.
- `getStatus()` — returns `{ maintenance, startedAt, reason, retryAfterSeconds: 5 }`.
- `checkRestoreCompleted()` — polls for `.cambusa-restore-completed` (`restoredAt > bootTime`) and triggers graceful shutdown (`SIGTERM`) so `supervisord` restarts the backend with a fresh database handle.

### 4.2 `@BypassMaintenance()` Decorator & Global `MaintenanceGuard`
- Register `MaintenanceGuard` globally (e.g. `APP_GUARD` in NestJS, or first middleware in Express/Fastify) so it executes **before** authentication and tenant guards.
- If `!maintenanceService.isActive()`, return `true`.
- If route/controller has `@BypassMaintenance()`, return `true`.
- Otherwise, set `Retry-After: 5` header and throw HTTP `503` with `code: 'MAINTENANCE_MODE'`.

### 4.3 `BackupService`
- Resolves `backupDir` from `BACKUP_DIR` or `dirname(dbPath)`.
- Formats UTC timestamp as `YYYY-MM-DD_HH-mm-ss`.
- Uses streaming ZIP compression (`archiver('zip', { zlib: { level: 6 } })`) to avoid buffering large `uploads/` folders in memory.
- Pruning logic: list files matching `^<app>-backup-.*\.zip$`, sort by `mtimeMs` descending (tie-break by filename descending), and `unlinkSync` everything from index `retentionCount` onward.

### 4.4 `BackupSchedulerService` & Manual CLI
- On startup (`OnModuleInit`), if `BACKUP_ENABLED === 'true'`, parse `BACKUP_CRON` with `BACKUP_TZ` (e.g., `cron` package `CronJob.from(...)`). Log invalid expressions as errors without crashing the server.
- Stop the cron job cleanly on shutdown (`OnModuleDestroy`).
- Provide a standalone CLI script (e.g. `npm --prefix backend run backup:now`) that bootstraps the application context without HTTP, calls `backupService.runBackup('manual')`, logs the output path and size, and exits.

---

## 5. Frontend Implementation Contract

### 5.1 Common Detection Layer (Both Modes)
1. **Startup Probe**: On app initialization, call `GET /api/maintenance/status?_t=<timestamp>` with `cache: 'no-store'`.
2. **HTTP Interceptor**: Inspect all `/api/*` HTTP errors (except `/api/maintenance/status`).
   - Trigger maintenance state **ONLY** when `status === 503` AND `error.code === 'MAINTENANCE_MODE'`.
   - **Do NOT** trigger maintenance on network errors (`status === 0` or `!navigator.onLine`), which represent client offline state.
3. **Polling Loop**: While maintenance is active, run a 1-second countdown timer starting from `retryAfterSeconds` (default `5`s) and poll `GET /api/maintenance/status?_t=<Date.now()>` (`cache: 'no-store'`). Provide a manual "Check now" button.

### 5.2 Frontend UI Behavior — Choose Based on App Architecture

#### Mode A: Online-Only Application (Recommended for Dressly if not offline-first)
- **Takeover**: At the root component (`App`), render a full-screen `MaintenanceComponent` instead of `<app-shell>` / router outlet whenever `isMaintenance()` is `true`. This unmounts active views and stops background polling/mutations.
- **Recovery**: As soon as `GET /api/maintenance/status` returns `{ maintenance: false }`, stop polling and execute `window.location.reload()` so the application cleanly re-initializes with fresh server state.

#### Mode B: Offline-First PWA (Used in Cambusa)
- **Non-blocking**: Keep the application shell mounted so users can continue reading and writing to IndexedDB offline.
- **Cached Auth Preservation**: `AuthService` MUST preserve the cached user (`localStorage`) and active tenant/household ID whenever `/api/auth/me` fails with `503 MAINTENANCE_MODE` or a network error (`status === 0`), and skip session-expiry/refresh redirects while `isMaintenance()` is `true`. Once maintenance ends, `AuthService` refreshes the user session in the background.
- **Sync Pause**: When `isMaintenance()` is `true`, `SyncService` pauses sync attempts and switches status to `'maintenance'` (instead of `'error'`).
- **Sync Indicator Warning**: Inside the sync status menu/dropdown, display a warning banner stating that syncing is paused due to maintenance mode, along with the live recheck countdown and a "Check now" button.
- **Auto-Resume**: As soon as `GET /api/maintenance/status` returns `{ maintenance: false }`, exit maintenance mode and immediately trigger `sync()` to flush queued local mutations.

---

## 6. Verification Checklist for Target Project

- [ ] `GET /health` returns `200 OK` with `maintenance: true` during backup.
- [ ] `GET /api/maintenance/status` returns `200 OK` with `Cache-Control: no-store` during backup.
- [ ] All other `/api/*` endpoints return `503` with `code: "MAINTENANCE_MODE"` and `Retry-After` header during backup.
- [ ] Generated `.zip` resides in the same directory as the DB/uploads, contains a valid DB snapshot, `uploads/`, and `metadata.json`.
- [ ] Failed backups still disable maintenance mode in `finally`.
- [ ] Old backups beyond `BACKUP_RETENTION_COUNT` are pruned automatically.
- [ ] Frontend enters maintenance state on `503 MAINTENANCE_MODE` (not on offline `status === 0`) and automatically recovers when `/api/maintenance/status` returns `maintenance: false`.
