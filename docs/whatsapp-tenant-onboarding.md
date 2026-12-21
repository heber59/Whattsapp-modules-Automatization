# Multi-business WhatsApp (feature branch)

Each business has one dedicated Meta phone-number ID. The same platform Meta
application receives callbacks for authorized businesses. Tenant keys are not
created by this software. Provider charges, app review, account registration,
number migration, WABA subscription, and live testing are outside the local implementation.

## Configure when you are ready

1. Use your existing Meta app and verified business. Enable the WhatsApp product,
   permissions `whatsapp_business_management` and `whatsapp_business_messaging`,
   and obtain the app ID and server-side app secret. Obtain appropriate business
   tokens for that **same** app through Meta's authorized onboarding process.
2. Set `META_APP_ID`, `META_APP_SECRET`, `META_VERIFY_TOKEN`, a supported
   `META_GRAPH_VERSION`, and a random 32-byte hex `META_TENANT_ENCRYPTION_KEY`
   in API and worker only. Generate the encryption key locally using
   `openssl rand -hex 32`; securely retain the key separately from database backups.
   Never paste keys in chat, repository, screenshots or public environment variables.
3. Apply migrations to an approved database after backup. Configure a valid public
   HTTPS callback `/webhooks/whatsapp`, subscribe the application to each WABA
   and its messages events via Meta's official configuration (not automatic here).
4. The business owner/admin publishes a flow, enters its phone ID, WABA ID and
   access token in the WhatsApp settings, then saves. Provider token verification
   checks app ID, validity, scopes and membership in the WABA phone list. The
   token is encrypted with AES-256-GCM and is never returned by the API. Token
   rotation is supported without changing number or WABA. A phone cannot be
   assigned to another business; number replacement requires a separately reviewed
   migration so histories are not reassigned.
5. Test two distinct businesses and test numbers under the approved Meta test
   setup before approving a commercial rollout. Check that each sends/receives
   independently, wrong-WABA events are ignored, and confirm device delivery,
   retry, duplicate prevention and manual-review recovery. Meta's own charges
   can apply to real usage; do not enable production sends until authorized.

Existing pilot env configuration is preserved when present. Do not redefine
`META_PHONE_NUMBER_ID` or `META_BUSINESS_ID` to migrate a connected tenant.
The server receives signed callbacks and resolves tenant via WABA plus phone ID;
its sender uses the corresponding per-tenant token. Simulation does not use Meta.

Official references:
- https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/phone_numbers/
- https://developers.facebook.com/docs/graph-api/reference/debug_token/
- https://developers.facebook.com/docs/whatsapp/cloud-api/webhooks/
