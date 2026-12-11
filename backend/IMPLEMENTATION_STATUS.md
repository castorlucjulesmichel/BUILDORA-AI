# Implementation status

## Committed source code
- Responsive dashboard and PWA shell.
- Four-language interface: French, English, Haitian Creole and Spanish.
- Supabase email sign-up/sign-in page and browser configuration template.
- Browser-local draft fallback and Supabase cloud project create/list integration.
- PostgreSQL schema for profiles, projects, versions, files, build tasks, credit ledger, per-app subscriptions, PayPal orders and admin settings.
- Protected credit package and per-operation pricing catalog; all new entries are disabled until configured.
- Authenticated Edge Functions for project create/list, account overview and build-task queue.
- Atomic server-side credit reservation and refund/complete RPCs.
- RLS ownership policies and protection against user self-promotion to admin.
- GitHub Actions Android debug APK build pipeline.
- GitHub Pages deployment configured through GitHub-managed Pages workflow.

## Not live yet
- Dedicated BUILDORA Supabase project is not connected; SQL migrations and Edge Functions are not deployed.
- Frontend account and cloud project features require public Supabase URL/key configuration.
- Dashboard still supports local drafts; AI generation, editing, repair and test workers are not implemented.
- PayPal order creation, capture, webhook verification, credit settlement and refunds are not active.
- Monthly per-app subscription checkout and lifecycle/suspension are not active.
- Customer cloud file storage, isolated build workers, hosting and production web deployment are not active.
- APK workflow currently produces a debug APK only; production signing/release process is not configured.

## Security
- Never place service-role key, PayPal secret, AI provider key or Android signing material in browser code or this public repository.
- Customer balances, payment completion, admin settings and build execution must be controlled by trusted server-side functions.
- Do not reuse a database from MYSTRO Shop, MYSTRO INTERNET or any other project.
