# Implementation status

## Committed source code
- Responsive BUILDORA dashboard and installable PWA shell.
- Interface translation layer for French, English, Haitian Creole and Spanish.
- Email sign-up/sign-in page prepared for Supabase Auth.
- Local draft saving in the browser (not cloud sync).
- PostgreSQL schema for profiles, projects, versions, files, build tasks, credit ledger, per-app subscriptions, PayPal orders and admin settings.
- Authenticated Edge Functions to create a project with its first version and list the signed-in user's projects.
- RLS ownership policies and a database trigger preventing users from changing their own role to admin.
- GitHub Pages deployment workflow.

## Not live yet
- The separate BUILDORA Supabase project has not been connected; migrations and Edge Functions have not been deployed.
- The frontend account page remains in preview mode until the public Supabase URL and anon/publishable key are configured.
- Dashboard drafts are saved only in the current browser/device.
- AI generation/edit/repair workers, credit reservation and settlement, PayPal order capture and webhook verification, monthly app subscriptions, cloud file storage, web hosting, isolated APK/AAB builds and signing are not active.
- No APK has been built or signed yet.

## Security
- Never put a Supabase service-role key, PayPal secret, AI provider key or Android signing key in browser code or this public repository.
- Customer balances, payment completion, admin settings and build execution must be controlled by trusted server-side functions.
- Do not reuse a database from MYSTRO Shop, MYSTRO INTERNET or any other project.
