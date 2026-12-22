# Monthly subscriptions

Basic costs COP 59,000 per month. Pro costs COP 89,000 and offers AI replies after separate setup. Plan selection does not enable an AI provider. Existing full-access subscriptions retain COP 50,000. Public requests collect contact details only. Owners submit a plan ID (basic or pro) for checkout. The server determines the price.

**Disabled by default.** Keep payment instruments outside Ottervia. Local tests require no provider accounts or charges. Complete onboarding, contract, tax, invoicing and fee review before launch. All provider tests require isolated sandbox credentials and data.

## Design
- Only business owners can start, refresh or cancel checkout and see the hosted payment link. Reserve a unique reference before contacting the provider. Review timeouts manually. Always confirm cancellation.
- Verify the signed webhook manifest and resource ID, then fetch canonical provider records. Match the subscription, local reference, plan amount, currency and frequency. Versions and timestamps prevent stale updates. Only approved, unrefunded payments grant access through the scheduled debit date plus one calendar month. Duplicate charges, preapproval and checkout redirects cannot extend access.
- Cancellation disables entitlement and stops future provider payments when confirmed. A paid customer access/refund policy and resubscription after cancellation need a commercial decision before launch; cancelled and ambiguous checkout rows intentionally cannot create duplicate subscriptions automatically.
- Test authorization, payment, duplicate and stale notifications, pauses, cancellation, refunds, failed charges and renewal. Reject unreconciled notifications so the provider retries. Refresh checks preapproval only. Reconcile missing payment events with provider records.

## Optional pilot and enforcement
An operator with trusted database access may grant an approved, explicit trial duration (not exposed as a self-service endpoint). E.g. in a dedicated **test database**, after creating a dummy business:
```sql
INSERT INTO app.billing_subscriptions(business_id,plan,status,trial_until)
VALUES ('00000000-0000-4000-8000-000000000001','basic','trialing',now()+interval '7 days');
```
Replace the UUID with the actual authorized test business's UUID and choose an approved duration before any real use. Starting checkout uses that row without erasing its trial. The pilot can stay outside automated billing; enabling BILLING_ENFORCE must require an eligible active paid/trial subscription for each non-legacy connected business. Requesting checkout is never sufficient.

## Launch checklist (future, not completed)
1. Configure allowed merchant account/application through https://www.mercadopago.com.co/developers/ after confirming fees and commercial terms.
2. Create isolated sandbox credentials and webhook signing secret, put them **server-side** (never in NEXT_PUBLIC variables or Git), set BILLING_PROVIDER=mercadopago (leave BILLING_ENFORCE=false). Verify exact WEB_ORIGIN, use HTTPS.
3. Configure provider webhooks /webhooks/mercadopago for subscriptions and payments on the API, not the web proxy. Use separate environment/database for sandbox.
4. Apply migrations through 010 and validate scenarios above with test cards; no real charge without owner decision. Keep production billing disabled until acceptance and explicit authorization.
5. Decide charge/refund/access-after-cancellation and resubscription policies. Document manual reconciliation for abandoned checkout and monitoring.

Sources: [pending preapproval](https://www.mercadopago.com.co/developers/es/docs/subscriptions/integration-configuration/subscription-no-associated-plan/pending-payments), [notifications](https://www.mercadopago.com.co/developers/es/docs/subscriptions/subscription-notifications), [webhook verification](https://www.mercadopago.com.co/developers/es/docs/subscriptions/additional-content/your-integrations/notifications/webhooks), [authorized payment](https://www.mercadopago.com.co/developers/es/reference/online-payments/subscriptions/get-authorized-payment/get).
