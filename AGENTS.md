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
