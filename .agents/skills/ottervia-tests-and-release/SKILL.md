---
name: ottervia-tests-and-release
description: Validate focused Ottervia changes and coordinate dependency, CI, migration, container and manual release checks without touching live providers.
---

# Validation and release

Read .ai first. Confirm the approved scope, target branch and exact revision.
Keep the working diff focused. Use existing test entry points rather than
inventing redundant checks. Run the affected checks and report what did not run.

- During changes: targeted unit and integration tests for the actual behavior
  changed, with synthetic data; check a failing path and relevant permissions.
  A second check or reviewer independently confirms the result and diff.
- At integration: pinned Node and pnpm, frozen installation, lint, typecheck,
  relevant API/worker tests, CI selection tests, dependency audit and production
  builds. Run web E2E after its build. Preserve real regression assertions.
- If shared contracts, lockfiles, migrations, Compose or release logic change,
  run the relevant consumer and orchestration checks. Use existing local
  PostgreSQL and Redis fixtures, not a live database. Verify one-shot migrate
  exit success and no direct production database/API publications. Never
  overwrite a user working environment or weaken HTTPS to make a test pass.
- Treat passing tests, production builds, local Docker rehearsal, and actual
  live-provider acceptance as different evidence. No claim of operational
  readiness without the outstanding checks. Explicitly label simulation/demo.
- For security-sensitive changes, inspect the merged diff for tenant bypasses,
  plaintext secrets, logging of customer data, missing rollback/recovery
  behavior and inadvertent external calls.

Release only according to .ai and the user's explicit publication instruction.
The coordinator reconciles changes and lockfile once; no automatic main merge,
deployment, real payment, messages, provider signup or secret generation.
Document revision, changed paths, exact checks/results and unresolved risks.
Use docs/container-deployment.md and docs/production-operations.md for
container lifecycle and backup/restore prerequisites.
