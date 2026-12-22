# Ottervia containers: local authoring only

**Production blocked.** Build definitions exist, but the restricted database role currently supports local authoring only. Production cannot start. Live WhatsApp, operations, payment providers and model APIs require separately reviewed tenant-scoped policies and acceptance. Never change roles or disable RLS to work around this gate.

## First run (new disposable development project)

Keep existing Ottervia and AlPos instances running. Use a separate checkout, environment file, Compose project and named volumes. Do not borrow or delete earlier volumes.

```powershell
Copy-Item .env.container.example .env.container # First setup only
# Edit .env.container privately; example values are disposable only.
# Choose unused WEB_PORT and API_PORT; WEB_ORIGIN must match browser.
# Example: WEB_PORT=33150 API_PORT=33151 WEB_ORIGIN=http://localhost:33150
docker compose --env-file .env.container -f compose.container.yaml -p ottervia-authoring config --quiet
docker compose --env-file .env.container -f compose.container.yaml -p ottervia-authoring up --build -d --wait
docker compose --env-file .env.container -f compose.container.yaml -p ottervia-authoring ps -a
```

Web defaults to port 3100, API to 3101; change them if occupied. PostgreSQL and Redis have private networks and persistent named volumes. The one-shot migration service runs unchanged schema migrations and applies the versioned authoring SQL bundle atomically. Runtime is neither owner nor superuser. Health scope is `local-authoring-only`; missing policies prevent readiness.

## Authentication and safe scope

Use only a disposable local Supabase Auth project. In .env.container set:

```dotenv
SUPABASE_URL=http://host.docker.internal:54321
SUPABASE_ALLOW_DOCKER_HOST=true
SUPABASE_PUBLISHABLE_KEY=<local publishable key>
BILLING_PROVIDER=disabled
BILLING_ENFORCE=false
OTTI_MODE=rules
```

Generate separate private DB and Redis secrets and a 32+ character WEB_AUTH_SECRET. Do not add Meta, billing, or model credentials. The system worker only reports its heartbeat. Create a synthetic account and shop, propose a flow with Otti, review, save and publish a test version. Publication does not send messages.

The verified principal is scoped to each transaction. The local authoring role can read only its own profile and memberships, read member flows, and write owner/admin drafts and versions. The initial business factory derives ownership from that principal. Public contact requests are insert-only. No runtime grants exist for provider tables, membership edits or migration history. Contextless and cross-business access fails closed. Application code remains responsible for authenticating principals; the database is not an independent JWT verifier.

## Rebuild, stop and promotion

Use the same Compose arguments with `up --build -d --wait`, `logs --tail 100`, or `down`. Never `down -v` for retained data. See [database](database.md) and [production operations](production-operations.md) for backup planning.

A new policy release must verify real Docker login, isolation and authoring before promotion to develop. Main and production remain blocked until the separate webhook, worker and billing policy design and tests are complete. No live deployment, account creation or DNS action is authorized by these files.
