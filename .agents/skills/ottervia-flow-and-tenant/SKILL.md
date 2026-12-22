---
name: ottervia-flow-and-tenant
description: Modify Ottervia's merchant flow runtime, published workflow versions, tenant-scoped API and provider integrations while preserving isolation and delivery safety.
---

# Flow, tenant and provider boundaries

Locate existing behavior in docs/flows.md, docs/operations-and-authoring.md,
docs/whatsapp-tenant-onboarding.md, docs/billing.md or docs/otti.md. Confirm the
supporting implementation and tests; documentation alone is not proof.

- Keep merchant drafts distinct from immutable published versions. Validate
  graph inputs, references, limits, branching and transitions with existing
  contracts. Preserve revision and idempotency semantics. Prefer a small change
  to an existing node or service over duplicating execution logic.
- Verify authenticated business membership and required owner/operator role
  before any tenant-scoped action. Carry business identity into queries, queue
  claims and provider calls; verify associations at every boundary. Never
  trust business IDs, phone IDs, prices or provider outcomes solely from a
  request. Add a negative cross-tenant test when changing these boundaries.
- Use the existing credential gateway and encrypted credential storage.
  Webhooks must verify signatures before applying effects, deduplicate events
  and reject mismatched provider objects. Preserve uncertain-send manual review
  and bounded retries; do not blindly retry charges or message delivery.
- Billing entitlement follows verified canonical provider records. Keep
  test fixtures isolated from production data. Otti proposals are drafts and
  must not publish/send or invent merchant data. Keep deterministic rules as
  the default, billing disabled, and Meta credentials unset unless the user
  explicitly authorizes a separate provider setup.
- Preserve merchant data and public contracts; no new migrations for changes
  that existing schema can express. Never edit an applied migration.

Check flow execution, publication validation, membership/roles, two independent
tenants, retries and failure recovery as relevant. Use local simulated
providers and dummy records only unless separately authorized. UI changes use
colombia-sales-ui, including mobile, keyboard and both languages.
