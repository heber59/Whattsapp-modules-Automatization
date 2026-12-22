# Ottervia working flow

Use this workflow with AGENTS.md and .ai. The latter controls approvals,
documentation, tests and publication. Repository source, tests and accepted
design decisions are authoritative; generated navigation aids are not.

## Scope → locate → change → verify

1. Confirm the goal, affected areas and approval before edits. Preserve
   unrelated work. For complex or cross-module tasks, start with the Graphify
   index and repository docs; for small edits, read the known code and tests.
2. Identify existing behavior, callers, contracts and invariants. Record
   concrete file paths. Split independent areas only when useful and allowed;
   appoint one writer for shared files and a coordinator for integration.
3. Apply the Ponytail principle: the smallest clear change that meets the
   actual need. Reuse existing services, components, contracts and test
   helpers. Avoid speculative abstractions, unnecessary libraries and parallel
   implementations. Never trade away tenant isolation, validation, security,
   accessibility, error handling or regression tests for a shorter patch.
4. Verify behavior through its actual entry point using synthetic records.
   Use an independent test or review of the merged implementation, not merely
   a repetition of the original reasoning. Fix regressions, update relevant
   docs and report skipped checks with reasons.
5. Refresh the graph after an approved code change if affected. Inspect
   generated diff and do not treat the index as an execution contract.
   Follow the explicit publication rules in .ai: never deploy by default.

## Graphify context navigation

The repository graph is code-only:
- src/graphify/graph.json: machine-readable symbol/relationship index.
- src/graphify/GRAPH_REPORT.md: human-readable navigation summary.
- scripts/graphify/refresh.py: approved local refresh entry point.
- Pinned dependency: graphifyy[sql]==0.9.132, in an isolated repository environment (see scripts/graphify/README.md).
- GRAPHIFY_BACKEND=none and GRAPHIFY_QUERY_LOG_DISABLE=1: no remote inference
  and no query logging. Use no paid or external model calls.

Inspect a relevant community and a small neighborhood around the requested
symbols, then open their implementations, callers and tests. Do not load an
entire graph into context. If stale or unavailable, refresh locally using the
repository script or use targeted search. No global installation. Never
include .env files, credentials, customer messages, DB dumps or live data.
Check the current working tree/revision and graph output before relying on it.

## Task skills

- ottervia-context-navigation: complex code discovery.
- ottervia-flow-and-tenant: engine, versions, tenants, providers and billing.
- colombia-sales-ui: Colombian merchant UX, both languages and accessibility.
- ottervia-tests-and-release: checks, containers and manual publication.

Skills live under .agents/skills/ and supplement, not override, .ai.
Keep documentation in English; interface text remains Colombian Spanish
and English under the existing portal rules.

## Release note

Container release PR #55 remains under review: authenticated container use is blocked by the existing app-table RLS configuration and the separate runtime role. Do not merge or use the container release for production before a reviewed, fail-closed authorization design is tested. Host local development continues separately.

## Ottervia brand and interaction

Use the approved swimming otter carrying a message envelope, unchanged in
shape and proportions; the approved PNG master stays in public, with lossless WebP and square transparent PNG derivatives for the header and favicon. Avoid substitute initials, stretching or decorative
effects that obscure the mascot. Keep the brand recognizable in both themes.

Use deliberate 350–550 ms eased transitions for navigation or panel opening.
Keep headings, navigation and action labels anchored; preserve the current
panel until its replacement is ready, then reveal the new surface from the
initiating control. Avoid fade-to-zero, spinner-only page replacement and
layout jumps. Support reduced motion, direct links, keyboard focus and
mobile-width controls. State changes inside a conversation should preserve
preceding messages; no animation may obscure a pending/error state.