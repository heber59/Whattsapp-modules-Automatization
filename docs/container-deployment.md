# Ottervia container development and deployment

This configuration builds the application without enabling paid services, creating provider accounts, registering Meta or sending real WhatsApp messages. Docker Desktop (Linux containers) or Docker Engine with Compose v2 is required. Check free disk space before the first image build.

## Architecture

- Next.js web: host port 3100 in development, calls API over the internal network.
- NestJS API: local host port 3101 in development for Swagger and health checks; no direct port in production.
- Worker: shared backend image, launches worker rather than HTTP server.
- PostgreSQL and Redis: private Compose services and persistent named volumes; use service DNS names and container ports, not host localhost.
- Migrate: one-shot service waits for healthy data services and runs migrations before the API and worker start. Runtime database role is separate from migrator and administrator roles.
- Production: overlay uses production images and ingress on internal 8080, published on loopback host 3100 by default. An external trusted HTTPS reverse proxy is required for actual deployment.

The existing host-oriented compose.yaml workflow remains available. Do not reuse its data volumes or operate on another active checkout by accident.

## First run in development (PowerShell)

From the dedicated checkout:

~~~powershell
Copy-Item -LiteralPath .env.container.example -Destination .env.container
# First setup only. Edit .env.container privately; preserve values on subsequent runs.
docker compose --env-file .env.container -f compose.container.yaml -p ottervia-dev config --quiet
docker compose --env-file .env.container -f compose.container.yaml -p ottervia-dev up --build -d --wait
docker compose --env-file .env.container -f compose.container.yaml -p ottervia-dev ps -a
~~~

Open http://localhost:3100. API health: http://localhost:3101/health. Development Swagger: http://localhost:3101/docs. These checks do not certify live messaging, billing, Supabase or worker delivery. To change the development port defaults, use WEB_PORT and API_PORT and keep WEB_ORIGIN identical to the exact browser origin, with scheme and port, no trailing slash.

Use the example values only for disposable local development. Generate private random values for POSTGRES_ADMIN_PASSWORD, POSTGRES_MIGRATOR_PASSWORD, POSTGRES_RUNTIME_PASSWORD, REDIS_PASSWORD (hex URL-safe) and WEB_AUTH_SECRET (64 hex characters; production refuses weaker/default examples). Web and API must use the same WEB_AUTH_SECRET. Keep database roles distinct; do not expose the migrator or administrator credentials to runtime application containers. Do not use real credentials in a dummy environment, browser variables, image layers, Git or shared logs.

### Supabase Auth (optional, local development only)

Authentication requires both SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY. Without them, public pages and health checks may work, but authenticated operations fail closed. Start an existing local Supabase CLI stack outside these Compose files. Application PostgreSQL is separate from the Auth stack.

In the development container environment:

~~~dotenv
SUPABASE_URL=http://host.docker.internal:54321
SUPABASE_ALLOW_DOCKER_HOST=true
SUPABASE_PUBLISHABLE_KEY=<your local Supabase publishable key>
~~~

Docker Desktop resolves host.docker.internal to the host, while localhost inside the container refers to itself. Use the local publishable key (not service-role key); use test accounts and configure required exact browser redirect origins in the local Auth configuration. Do not expose local Supabase publicly. Production must use an HTTPS Supabase origin with SUPABASE_ALLOW_DOCKER_HOST=false. No new platform account or remote project is needed for a local walkthrough.

### Safe provider defaults

Keep BILLING_PROVIDER=disabled, BILLING_ENFORCE=false and OTTI_MODE=rules. Deterministic Otti requires no paid model provider or API key. Leave real Meta and payment credentials unset. Connecting a tenant's actual phone and verifying delivery require approved Meta setup and separate acceptance testing: see [WhatsApp tenant onboarding](whatsapp-tenant-onboarding.md). See [billing](billing.md) for the disabled-by-default payment integration. Enabling live providers is a separate decision and may incur fees.

## Inspect, rebuild and stop development

~~~powershell
docker compose --env-file .env.container -f compose.container.yaml -p ottervia-dev ps -a
docker compose --env-file .env.container -f compose.container.yaml -p ottervia-dev logs --tail 100
docker compose --env-file .env.container -f compose.container.yaml -p ottervia-dev up --build -d --wait
docker compose --env-file .env.container -f compose.container.yaml -p ottervia-dev down
~~~

Rebuild after source edits; a host file watcher is not assumed. Review logs privately and do not share connection strings, tokens, signing headers or message bodies. Stop with down, not down -v: named volumes preserve data. Development and production Compose project names differ and have separate networks/volumes. They use the same host web port by default, so stop development or deliberately choose a different port before running both.

Migration service is one-shot and should be exited successfully (code 0). A nonzero status means stop the rollout and inspect the migrate log. Before each release, ensure migration runs again against the correct database with the new compiled migration code. Applied migration files must remain immutable. Do not run concurrent migration commands or start API and worker against an old schema. For a production update, review compatibility, take an approved backup and establish a recovery plan before applying changes. An image rollback does not reverse a schema migration.

## Production-shaped rehearsal

Use a different private .env.production file and data volumes. For zero-cost rehearsal, keep external providers disabled. The production image uses NODE_ENV=production, so session cookies are Secure. Ordinary HTTP is only useful for ingress and health smoke checks; test login, redirects and session renewal using a trusted HTTPS origin. Do not weaken cookies to make HTTP sign-in work.

~~~powershell
Copy-Item -LiteralPath .env.container.example -Destination .env.production
# First setup only. Replace defaults privately.
docker compose --env-file .env.production -f compose.container.yaml -f compose.production.yaml -p ottervia-prod config --quiet
docker compose --env-file .env.production -f compose.container.yaml -f compose.production.yaml -p ottervia-prod up --build -d --wait
docker compose --env-file .env.production -f compose.container.yaml -f compose.production.yaml -p ottervia-prod ps -a
~~~

Set PRODUCTION_WEB_ORIGIN=https://<your-approved-domain> (exact origin, no trailing slash) in .env.production. Never use the development database or secrets in production. Configure strong separate credentials, a consistent browser/API session secret, and private server-side keys before provisioning the intended deployment. Preserve encryption keys independently from the database.

Default PROD_INGRESS_PORT=3100 publishes the HTTP ingress on host loopback. For actual deployment, configure an approved external TLS reverse proxy in front of the ingress, obtain valid TLS for the intended domain, and update Supabase Auth redirect settings accordingly. The container configuration does not create public DNS, certificates, hosting or any provider account. Inspect the merged Compose configuration privately (avoid printing secrets into shared logs) and verify no direct API, PostgreSQL or Redis port is open to the Internet. Restrict the TLS proxy/host access; trust only the intended reverse proxy when processing forwarded client addresses.

The ingress forwards normal browser paths, including /api/*, to Next.js. Only /webhooks/whatsapp (GET and POST) and /webhooks/mercadopago (POST) should reach the backend webhook routes. Preserve the original raw POST body, query parameters and signature/request headers. Avoid logging challenge/verify-token queries, auth headers, signatures and payloads. NestJS verifies provider signatures. Do not expose production Swagger or the general API. Register callback URLs with providers only after approved credentials, sandbox acceptance and fees/terms review. Do not expose the local rehearsal as a public production website.

## Release procedure

1. Build and test the exact revision locally using the pinned Node/pnpm versions and frozen lockfile. Run the existing lint, typecheck, unit/integration tests, build and audit gates. Verify Compose startup and successful migrations.
2. Use develop for reviewed and tested work; main is the manually approved release branch. This workflow does not automatically push, merge, release, deploy hosting or change live accounts. Promotion is manual after review.
3. Rehearse the production overlay with distinct volumes and secrets. Review routing, HTTPS session behavior, health, worker processing and graceful shutdown. No real providers in the rehearsal.
4. Before actual deployment, confirm approved hosting, domain/HTTPS, authentication configuration, scoped database roles, backup destination, available resources and a recovery plan. Pin reviewed release images; do not silently deploy floating branch code.
5. Take the approved backup, run/recreate the one-shot migrate service for the new release, require successful completion, and then start the application services from that same revision. Check API readiness and correct business flows before real traffic. Provider functionality remains disabled until separate acceptance.

## Operations and recovery

See [production operations](production-operations.md) for the existing local-only monitor, system worker heartbeat, aggregate queue status, authenticated encrypted backups and restore drills. The API health endpoint checks PostgreSQL and Redis; worker heartbeat verifies the system worker only, not live Meta. Execute operational scripts only against the explicitly chosen environment, using a suitable internal network connection from a trusted operator runner. Named Docker volumes are not backups. Preserve the application schema, relevant migration history, independently managed Supabase Auth identities, provider state and encryption keys separately. Never restore into the active database or run live backup/restore, provider or scheduled monitoring operations merely to demonstrate the stack.

For migration invariants see [database](database.md); for the existing host-oriented workflow see [local development](local-development.md).
