# BUILDORA AI backend foundation

This folder defines the first database foundation for the independent BUILDORA AI platform.

## Database
`database/001_initial_schema.sql` is a PostgreSQL schema designed for Supabase Postgres + Supabase Auth. It creates:
- User profiles and roles
- Customer projects, version snapshots and file metadata
- Asynchronous build-task records
- Separate credit wallet and immutable credit ledger
- One separate administration subscription per customer app
- PayPal payment orders
- Admin-controlled settings

Row Level Security is enabled. Customers can only read and modify their own project data. Clients cannot directly alter credit balances, mark PayPal orders paid, change subscription status, or run admin operations.

## Not live yet
The migration is source code only. It has not been applied to a database because no BUILDORA backend database is connected in this repository workflow. No API keys or payment secrets are present.

## Next server components
1. Authenticated project API
2. Private object storage for generated source files
3. Worker queue for AI generation, tests and repair
4. PayPal server-side order capture and verified webhooks
5. Per-app subscription lifecycle and suspension/restore
6. Isolated web and Android build workers

All secrets must remain server-side. Do not place Supabase service-role keys, PayPal secrets, model keys or signing keys in frontend files.
