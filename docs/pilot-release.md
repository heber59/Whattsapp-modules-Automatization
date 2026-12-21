# First merchant release

1. Choose the HTTPS domain and Linux host. Keep the API, worker, PostgreSQL and Redis on private networking. Expose the signed WhatsApp webhook through the selected ingress. Configure trusted proxies for the actual deployment.
2. Use the pinned Node and pnpm versions. Require a clean CI run including database and queue integration tests. Build the three artifacts from the same committed revision on Linux. Check each release.json against that revision. Local archives from a dirty Windows checkout are smoke tests only.
3. Configure secrets outside the archives using .env.example. Set WEB_ORIGIN to the public HTTPS origin on API and web, matching exactly. Check API_INTERNAL_URL, the shared WEB_AUTH_SECRET, Supabase redirect settings and Meta credentials. Avoid pointing previews at production data.
4. Back up the database, verify restore access and review pending migrations. Run pnpm db:migrate from the matching checkout. Start API and worker, then web. Verify session renewal, account recovery and business isolation with separate test accounts.
5. Check the public homepage in Spanish and English. Confirm /robots.txt, /sitemap.xml and the canonical link use the public domain. Verify the commercial plan catalog and a consented test lead. Confirm a purchase request reaches the team. Payment collection is separate.
6. Follow the [WhatsApp pilot](whatsapp-pilot-setup.md) with a test phone. Verify handoff and recovery after worker restart. Record delivery evidence before onboarding a merchant.

If requests fail or messages duplicate, pause onboarding and worker consumption. Inspect pending deliveries before replay. Restore the previous compatible artifacts together. Review schema compatibility before any database rollback.
