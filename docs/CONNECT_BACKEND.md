# Connect the dedicated BUILDORA backend

This checklist is required before real customer accounts, cloud projects, credits or payments can work.

1. Create a new Supabase project named BUILDORA AI. Do not reuse another app's project.
2. In the Supabase SQL Editor, apply migrations in this exact order:
   - `backend/database/001_initial_schema.sql`
   - `backend/database/002_auth_bootstrap.sql`
   - `backend/database/003_security_hardening.sql`
   - `backend/database/004_pricing_catalog.sql`
   - `backend/database/005_build_task_credits.sql`
   - `backend/database/006_private_project_storage.sql`
   - `backend/database/007_admin_pricing_access.sql`
3. Deploy Edge Functions:
   - `supabase/functions/create-project/index.ts`
   - `supabase/functions/list-projects/index.ts`
   - `supabase/functions/account-overview/index.ts`
   - `supabase/functions/enqueue-build-task/index.ts`
   - `supabase/functions/public-pricing-catalog/index.ts`
4. Configure Edge Function secrets:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (server-side Edge Functions only; never browser code)
5. Configure the public browser values in `supabase-config.js`: project URL and anon/publishable key only.
6. Configure Auth email confirmation and allowed redirect URLs for the final BUILDORA domain.
7. Add and verify an admin account securely; configure credit packages, operation credit costs, and monthly administration plans for each customer app before enabling them. The admin-only pricing tables are protected by row-level security; the public pricing endpoint returns only enabled catalog entries.
8. Test with two separate customer accounts and verify that neither can read or alter the other's projects, credits, payment status or role.

## Keep private

Never commit or paste a service-role key, PayPal secret, AI provider key, webhook secret or Android signing key into the repository or browser configuration. Those belong in Supabase Edge Function secrets or a protected build environment.

## Important

This connects accounts and project storage only after the migrations and functions are deployed. The build task endpoint can reserve credits and queue a task, but a real AI worker is still required to generate, test, repair and package source code. PayPal checkout/webhook verification, subscription lifecycle handlers, cloud hosting and production APK signing are not yet active.
