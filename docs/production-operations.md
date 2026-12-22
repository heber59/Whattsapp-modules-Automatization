# Operations without additional paid infrastructure

These utilities run locally or on the **already provisioned** API/worker host. Nothing here creates a cloud account, purchases storage, registers Meta, charges customers, or schedules a live job. A production deployment, credentials and a secure destination for copies remain prerequisites.

## Read-only monitoring

After building/installing the application and applying all migrations, configure `OPS_HEALTH_URL` to the API `/health` route (HTTPS for a remote host; HTTP only for loopback), and privately set the existing `DATABASE_URL` and `REDIS_URL` values. From the repository root:

```sh
node scripts/ops/monitor.mjs
```

The check uses the existing PostgreSQL and Redis services. It reports API readiness, the system worker's expiring heartbeat and aggregate stalled/failed/review-required WhatsApp inbox, outbox and notification counts; no customer identifiers, message bodies, account credentials or tokens. Exit 0 is healthy, exit 1 needs investigation and exit 2 means the check itself could not start. The worker refreshes its heartbeat every 10 seconds with a 45-second expiry. This only proves the system worker is running, not that Meta authentication, a tenant's phone, templates or actual WhatsApp delivery works. The backlog check complements it, but does not certify end-to-end provider acceptance. Two minutes is the initial queue-delay threshold; review it once real traffic is understood.

Use isolated Redis databases per environment (the queue names are already shared within a Redis database). Run the monitor every minute via the existing host's cron or supervisor **only after the deployment owner chooses where alerts should go**. Record the timestamp and exit status locally, restrict access and rotate logs. The scripts create no alerting provider subscription. Preserve enough local disk space and monitor host CPU, memory, disk usage, API uptime and database connection limits using the host's existing tools. Do not expose the aggregate monitor output as a public HTTP route.

### Recovery

* If API health fails, inspect existing API logs and connectivity to PostgreSQL/Redis; do not copy credentials into a report.
* If the heartbeat expires, inspect worker logs, process status and Redis connectivity. Restart the worker under the existing process supervisor once the cause is understood.
* If backlog is delayed, check worker state, tenant configuration, subscription status, and Meta delivery status. Inspect failed outbound work from the business operations UI; require manual review of an uncertain provider send. Do **not** clear the database, replay uncertain messages, reset provider IDs or disable security checks. A provider-side accepted message is not evidence of device delivery.
* After fixing the cause, re-run the check and verify the affected business with consenting test data before resuming live traffic.

## Encrypted PostgreSQL app-schema backups and restores

Requires PostgreSQL CLI tools `pg_dump`, `pg_restore`, `psql` compatible with the database version. Use an owner-approved account with app-schema read/dump privileges. Do not supply connection strings containing passwords on the command line. Configure `PGSERVICE` (restricted ~/.pg_service.conf / pgpass) or explicit `PGHOST`, `PGDATABASE`, `PGUSER` and a private password file/environment. Set an appropriate TLS mode for the existing PostgreSQL endpoint.

Generate a unique **32-byte base64 key** privately (for example, `openssl rand -base64 32`). Save it separately from the backup in a secure, access-controlled place. Export it as `OPS_BACKUP_KEY` through a private environment configuration, not in Git or a chat. If the application uses an encryption key for Meta credentials or other encrypted records, preserve the corresponding existing app key separately too. Losing either key can prevent recovery.

Use a private destination directory (mode 700) with enough space, never a public bucket or repository:

```sh
node scripts/ops/backup.mjs backup /private/backups/wa-2026-12-21.wabk
node scripts/ops/backup.mjs verify /private/backups/wa-2026-12-21.wabk
```

The custom-format consistent PostgreSQL archive contains the private `app` schema including migration checksums. It is encrypted with authenticated AES-256-GCM using a fresh random nonce. A plaintext dump is present only in a private temporary directory while the operation runs. Normal completion/failure cleans it up; a power outage or forced termination can leave a private `.wa-backup-*` directory, so secure the host and periodically review and safely remove abandoned temp files. The final backup is created exclusively (never overwritten) with restricted permissions. Verification authenticates/decrypts the archive and checks that PostgreSQL can list its contents. **Verification is not a restore drill.**

The application archive does not include Supabase Auth users/identities, provider-managed account settings, Redis state, environment secrets or external services. Preserve the original Supabase Auth project and its documented identity backups/recovery separately as available; an app-only archive cannot recreate identities. Redis is not the durable source for customer orders or notification records, but its own state and configuration must be considered as part of infrastructure recovery. Preserve deployment configuration and secret keys securely outside Git.

**Practice a restore only against a new disposable empty database with matching PostgreSQL extensions and roles.** The tool checks for an existing app schema and exact database name, requires explicit confirmation, and uses a single transaction. It does not create/drop a database. Existing ACLs are preserved; restore using the intended app owner and recreate necessary roles before restoring. Do not expose the recovered schema to browser/public roles. No actual production restore should ever use this procedure without a reviewed incident plan and admin authorization.

```sh
# Select the isolated target via PGSERVICE or private PG* env, never production.
export OPS_EXPECTED_DATABASE=wa_recovery_test
export OPS_RESTORE_CONFIRM=RESTORE_INTO_EMPTY_DATABASE
node scripts/ops/backup.mjs restore /private/backups/wa-2026-12-21.wabk
```

Confirm migration history, table/row integrity, app-owner and RLS privileges, association with the original Auth identities, and a local test flow while the restored instance remains disconnected from Meta and payment providers. A restore of an older backup may contain previously processed, pending or ambiguous work. Reconcile pending deliveries and billing with provider records before enabling any real worker; never replay blindly.

Suggested initial operating target: a nightly encrypted archive with a separate protected copy, at least seven daily generations where existing storage permits, and a monthly disposable restore drill. Set actual retention to business/privacy requirements. No automated live backup, deletion, scheduling or external copy is configured by this change. Document last successful backup, restore drill, age and size; rotate copies only after a newer one is verified.

## Verification limits

The included unit tests use synthetic bytes and status/threshold fixtures. A local disposable PostgreSQL 17 and Redis 8 drill also succeeded: migrations, synthetic user snapshot, encrypted backup, verification, restore into a separate empty database, expected row count, refusal of a second restore, API health and system-worker heartbeat. Production deployment monitoring, a restore rehearsal with the intended provider infrastructure, and real Meta delivery remain separate pre-release checks.
