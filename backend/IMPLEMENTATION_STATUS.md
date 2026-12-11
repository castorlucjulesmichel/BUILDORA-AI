# Implementation status

## Added to source repository
- Initial PostgreSQL data model with row-level security.
- User registration trigger that creates a profile and zero-credit wallet.
- Secure authenticated Edge Function to create a project and its first version.
- No client permission to set credit balances or mark PayPal payments as paid.

## Deployment requirements
These files are not active until the owner creates/connects the BUILDORA Supabase project, applies database migrations in order, configures function secrets and deploys the Edge Function.

Required public frontend configuration: Supabase project URL and anon/publishable key only.
Server-side only: service-role key, PayPal secret/webhook credentials, AI provider key and Android signing material.

The Edge Function uses the caller's JWT and database row-level security. It does not use a service-role key.

## Not implemented yet
- Sign-in/sign-up screens and session management in the frontend.
- Cloud project list and source file storage.
- AI generation workers and credit reservation/settlement.
- PayPal order creation, server capture, webhook signature verification.
- Subscription renewals, grace period and per-app suspend/restore.
- Secure isolated web/Android build infrastructure.
