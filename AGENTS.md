# Parallel delivery

Read .ai and [the branch and review workflow](docs/branch-workflow.md) for scope and publication rules. For a multi-area change, the coordinator
assigns independent work in parallel and records ownership before edits.
Each agent returns changed paths, tests, and remaining risks.

| Owner | Files and decisions |
| --- | --- |
| Acquisition | Web sales page, commercial forms and search metadata. Validate a visitor journey without sending live leads. |
| Merchant experience | Portal, business workspace, flows and operations. Check mobile use and switching businesses. |
| Platform | API, workers and migrations. Verify tenant boundaries and retry behavior. |
| Integration | Shared contracts, dependencies, CI and release checks. Reconcile lockfile once for all updates. |

Agree on contracts before splitting work. One writer per shared file, especially
globals.css and portal.tsx. Use the colombia-sales-ui skill for both web roles.
Keep identifiers and merchant data unchanged across languages.

The coordinator checks the combined diff, frozen installation, lint, typecheck,
tests and production build. Run web E2E after building. Report missing infrastructure
and live pilot evidence separately. Follow .ai for publishing.

## Context navigation and minimal delivery

Follow flow.md for the end-to-end workflow. For a complex or cross-module
task, use the code-only Graphify index first: inspect relevant communities
and graph neighborhoods, then locate authoritative source, tests and
accepted design decisions. Never paste the whole graph into context.
If stale or unavailable, follow flow.md's local refresh or targeted search.

Use the Ponytail principle (smallest clear change that satisfies the task);
reuse existing boundaries and components. Do not sacrifice security,
tenant isolation, accessibility, failure handling or regression tests.
Independently validate behavior and inspect the combined diff.

Read the relevant portable skill in .agents/skills/:
- ottervia-context-navigation for cross-module discovery.
- ottervia-flow-and-tenant for flow/runtime, tenant, billing and providers.
- colombia-sales-ui for merchant and acquisition UI.
- ottervia-tests-and-release for checks, containers and manual release.

These skills supplement .ai; its approvals, scope, language and publication
rules remain in force.
