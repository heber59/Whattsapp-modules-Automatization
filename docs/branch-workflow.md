# Branch and review workflow

`develop` is the integration branch for local testing; `main` is the
production release branch. Santiago is the only person who decides and
performs merges. Agents prepare changes and evidence; no merge, auto-merge,
deployment or branch deletion is allowed for agents.

## One task, one reviewable branch

1. Fetch the latest remote refs. Start a descriptive task branch from
   `origin/develop` and preserve unrelated work. For a dependent change,
   use an explicitly named predecessor review branch and document the order.
2. Implement the smallest complete change. Reuse components, contracts and
   Agent Skills; use the local graph when available. Preserve tenant
   isolation, security, accessibility and tests. Keep secrets and customer
   data out of Git.
3. Run affected tests, lint, typecheck and build; an independent reviewer
   records evidence, remaining blockers and the scope of the change.
4. Before opening or updating the PR, verify **additions + deletions ≤ 1,000**
   against its actual target (not an arbitrary earlier commit). Count all
   code, tests, config and docs; disclose binary/generated artifact sizes.
   Use GitHub's PR counts as final verification. Never squash unrelated code
   or manipulate formatting to bypass the limit.
5. Open the PR against `develop` or the explicit predecessor with the
   agreed scope, exact source/target, tests, blockers and prerequisites. A
   larger feature must be split into coherent, independently reviewable
   increments; no incomplete or unsafe dependency groups.
6. Santiago reviews and merges each PR in order. For stacked PRs, retain
   predecessor branches until all dependent reviews are integrated; after
   a predecessor merge, retarget the next PR to `develop` and recalculate.
   Preserve merge ancestry for the stack; if squash/rebase was used, rebuild
   the remaining branch on the new base before retargeting.

## Release and cleanup

- After local acceptance and security gates, Santiago promotes reviewed
  changes from `develop` to `main` through a PR. If the promotion exceeds
  the line limit, prepare complete smaller release batches from reviewed
  commits; do not merge an oversized PR.
- Do not activate production, Meta, billing or paid models until their
  independent acceptance and authorization.
- Delete a task branch only after its changes are integrated or its
  replacement is verified and reviewed, no open PR targets it, and no
  stacked branch needs it. Santiago approves the cleanup. Never delete
  `main` or `develop`.
- Stale Dependabot branches are not reopened automatically: compare current
  manifests/lockfile and security actions before deciding cleanup.
