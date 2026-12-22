# Monthly subscription (COP 50,000)

The existing full-access plan remains COP 50,000/month. No promotional amount or automatic trial term has been invented. The public landing page still collects contact requests; an authenticated business owner manages the business's subscription from its workspace.

**Disabled by default.** No new service account, subscription or charge is needed to build, run the tests, or demonstrate the flow studio. No payment instrument data enters our application. The provider module implements Mercado Pago Colombia's documented pending preapproval checkout and is not a substitute for actual merchant onboarding, test/production credentials, contractual and tax/invoicing review, transaction-fee acceptance or end-to-end sandbox acceptance. Do not enable it solely because the local tests pass.

## Design
- Once configuration is explicitly enabled, a business owner prepares one monthly subscription (pending preapproval) and then chooses to continue in the official hosted checkout. The backend reserves a unique database reference before requesting checkout; a timeout becomes review, never an automatic create retry. The owner sees the provider-confirmed status and presses a separate confirmation before cancellation.
- Member access is business-scoped. Only owners can create, cancel, refresh or receive the checkout URL. A signed notification verifies the official HMAC manifest with constant-time comparison and matches the signed resource ID; it then fetches canonical provider data rather than trusting the notification body. Subscription ID, unique local reference, exact plan amount, currency and frequency are checked. Provider versions and charge timestamps protect against out-of-order changes; repeated charges cannot advance access multiple times. An approved, unrefunded associated payment supports entitlement through its scheduled debit date plus one calendar month. The date is not inferred from checkout return or preapproval alone.
- Cancellation disables entitlement and stops future provider payments when confirmed. A paid customer access/refund policy and resubscription after cancellation need a commercial decision before launch; cancelled and ambiguous checkout rows intentionally cannot create duplicate subscriptions automatically.
- Test mode should use a distinct application, database, credentials and webhook URL. No external calls are performed by unit tests. Test pending -> authorized -> approved, duplicate/out-of-order notifications, pause, cancel, payment refunds, charges failing and renewal. Verify the real Colombian hosted checkout URL before permitting it if provider changes hostname/path.
- If a signed notification cannot be reconciled, return a non-2xx response so the provider retries. Check provider webhooks and database status after deployment. Owner refresh updates preapproval status; payment status is reconciled by authorized-payment webhooks and subsequent payment webhooks. Missing payment events must be reconciled with provider records, not manually fabricated.

## Optional pilot and enforcement
An operator with trusted database access may grant an approved, explicit trial duration (not exposed as a self-service endpoint). E.g. in a dedicated **test database**, after creating a dummy business:
```sql
INSERT INTO app.billing_subscriptions(business_id,status,trial_until)
VALUES ('00000000-0000-4000-8000-000000000001','trialing',now()+interval '7 days');
```
Replace the UUID with the actual authorized test business's UUID and choose an approved duration before any real use. Starting checkout uses that row without erasing its trial. The pilot can stay outside automated billing; enabling BILLING_ENFORCE must require an eligible active paid/trial subscription for each non-legacy connected business. Requesting checkout is never sufficient.

## Launch checklist (future, not completed)
1. Configure allowed merchant account/application through https://www.mercadopago.com.co/developers/ after confirming fees and commercial terms.
2. Create isolated sandbox credentials and webhook signing secret, put them **server-side** (never in NEXT_PUBLIC variables or Git), set BILLING_PROVIDER=mercadopago (leave BILLING_ENFORCE=false). Verify exact WEB_ORIGIN, use HTTPS.
3. Configure provider webhooks /webhooks/mercadopago for subscriptions and payments on the API, not the web proxy. Use separate environment/database for sandbox.
4. Apply migration 009 and validate scenarios above with test cards; no real charge without owner decision. Keep production billing disabled until acceptance and explicit authorization.
5. Decide charge/refund/access-after-cancellation and resubscription policies. Document manual reconciliation for abandoned checkout and monitoring.

Sources: [pending preapproval](https://www.mercadopago.com.co/developers/es/docs/subscriptions/integration-configuration/subscription-no-associated-plan/pending-payments), [notifications](https://www.mercadopago.com.co/developers/es/docs/subscriptions/subscription-notifications), [webhook verification](https://www.mercadopago.com.co/developers/es/docs/subscriptions/additional-content/your-integrations/notifications/webhooks), [authorized payment](https://www.mercadopago.com.co/developers/es/reference/online-payments/subscriptions/get-authorized-payment/get).
