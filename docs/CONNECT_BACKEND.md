# Connect the dedicated BUILDORA backend

This checklist is required before account login, cloud projects, credits or billing can work.

1. Create a new Supabase project named BUILDORA AI. Do not reuse another app's project.
2. In the Supabase SQL Editor, apply these files in order:
   - `backend/database/001_initial_schema.sql`
   - `backend/database/002_auth_bootstrap.sql`
   - `backend/database/003_security_hardening.sql`
3. Deploy the Edge Functions:
   - `supabase/functions/create-project/index.ts`
   - `supabase/functions/list-projects/index.ts`
4. Configure the public browser values in `supabase-config.js`: project URL and anon/publishable key only.
5. Configure Auth email confirmation and allowed redirect URLs for the final BUILDORA domain.
6. Test with a new customer account and verify that one customer cannot read another customer's projects.

## Keep private

Never commit or paste a service-role key, PayPal secret, AI provider key, webhook secret or Android signing key into the repository or browser configuration. Those belong in Supabase Edge Function secrets or a protected build environment.

## Important

This backend connection checklist does not activate AI generation, PayPal billing, hosting or APK builds. Those services need their own implementation and verification before BUILDORA can be described as a complete app builder.
