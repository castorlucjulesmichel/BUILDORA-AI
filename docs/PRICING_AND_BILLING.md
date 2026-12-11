# BUILDORA pricing and billing rules

BUILDORA keeps two separate payment systems:

1. **Construction credits** pay for AI generation, edits, tests, repairs, builds and deployments. The admin defines each operation's credit cost and the available credit packages.
2. **App administration subscription** is a monthly subscription for each individual customer application. It is independent of the user's BUILDORA account and independent of construction credits.

## Pricing controls

- Credit packages have a stable code, localized name, credit quantity, USD price and enabled/disabled state.
- Operation prices are stored independently for generate, modify, test, repair, web build, Android build and deploy.
- New packages and operation prices start disabled. Do not invent prices or activate them before the admin configures them.
- PayPal is the only planned payment provider for both systems.
- The browser must never be trusted to report that a payment succeeded or decide how many credits to grant.
- Only a verified server-side PayPal capture/webhook may complete an order and update the credit ledger or an app subscription.
- Every app subscription is tied to one project. Expiration may suspend hosting for that project, but source and customer data must remain retained and exportable.

## Implementation state

Migration `004_pricing_catalog.sql` creates the protected catalog. It does not enable checkout or grant credits. Admin management UI, PayPal server verification, subscription lifecycle handlers and refund reconciliation still need implementation and deployment.
