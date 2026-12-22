---
name: ottervia-context-navigation
description: Navigate Ottervia's code-only Graphify index before complex cross-module changes, then confirm evidence in source files and product decisions.
---

# Find context without reading everything

Use when the request crosses modules, involves unfamiliar behavior, or changes
shared contracts. For a small, known-file edit, inspect that file and its
immediate tests directly.

1. Read AGENTS.md, .ai, flow.md and the relevant skill. Read the closest
   applicable repository document in docs/.
2. Inspect src/graphify/GRAPH_REPORT.md for the index revision and relevant
   communities. Query or filter src/graphify/graph.json for the named feature,
   symbols and immediate connections. Read a small neighborhood at a time.
   Do not paste the whole JSON or report into model context.
3. If the index is missing or stale, follow the repository refresh procedure
   in flow.md. Use the pinned, local code-only generator with remote inference
   and query logging disabled. No global installs or external provider calls.
   If unavailable, fall back to targeted repository search.
4. Treat graph edges as leads, not proof. Open the source definitions, callers,
   tests and applicable design decisions; compare signatures and actual
   runtime behavior. Do not assume a missing edge means no dependency.
5. Record file paths and the reason for touching them in the scope. Identify a
   single writer for shared contracts, migrations and lockfiles. Use the
   smallest existing seam; avoid new abstractions without a demonstrated need.

Never place credentials, environment contents, customer messages, database
exports or production records in graph queries or generated artifacts.
Generated graph artifacts are not application source or a substitute for tests.
