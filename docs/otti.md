# Otti — assistant for flow authoring

Based on the existing [flow contract](flows.md), [authoring rules](operations-and-authoring.md), and [merchant scope](product-scope.md). The workflow follows AlPos's [flow.md](https://github.com/heber59/pos-abastos/blob/main/flow.md) and [AGENTS.md](https://github.com/heber59/pos-abastos/blob/main/AGENTS.md): coordinate/ground, propose, evaluate against criteria, request changes where necessary, review human approval before integration. No AlPos customer data or code is imported.

Open Flow studio, choose a business where you are owner/admin, describe a workflow, answer clarifications, inspect source rules and proposed steps. Explicitly **open as a new draft** to review in canvas and simulate; save and publish remain separate controls. No database flow write, WhatsApp action, payment or publishing occurs from the assistant API.

## Retrieval & models

Small curated versioned corpus with lexical retrieval: always include graph, supported capabilities and review boundaries, plus relevant rules for orders, media, products, human handoff. Not a vector index or embedding service. Sources map to repository documents. Update the corpus with contract changes.

Default `OTTI_MODE=rules`: deterministic built-in authoring, no requests to models or external providers. Handles store order requests (including size/color/count), appointment requests, advisor handoff, exact hours, explicitly supplied media URLs or catalog entries, and asks for missing details. No automatic price or stock decisions. For example:
- Crea un flujo para mi tienda de ropa que pregunte la talla, el color y la cantidad.
- Quiero vender ropa con catálogo y precios. Productos: camiseta=50000, pantalón=70000.
- Quiero un menú de horarios. Horario: lunes a sábado 9 a 18.

Optional `OTTI_MODE=local` for a local model implementing OpenAI-compatible POST /v1/chat/completions, `OTTI_BASE_URL=http://127.0.0.1:11434/v1`, `OTTI_MODEL`. Only loopback addresses permitted. Remote is disabled unless administrator explicitly sets `OTTI_MODE=remote`, `OTTI_ALLOW_REMOTE_PROVIDER=true`, configured HTTPS /v1 base URL, server-only key, model. **Provider costs may apply: do not enable without approval.** Never choose provider from prompts; only merchant prompt/clarification plus public platform rules are sent. Do not input credentials or customer personal data. No model provider was contacted in testing. Response is bounded, parsed/validated against graph and API contract; invalid model output falls back to deterministic mode with a visible warning. Source is labelled accurately.

No arbitrary agents/tools/executable code. No live billing, Meta, publish or customer data. LLM may produce incorrect semantics even with structural validation, so human review and simulation are required. External template alerts must be configured separately. Catalog and media facts must be supplied; orders are requests pending quotation unless the merchant expressly supplies applicable rules.
