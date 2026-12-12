# BUILDORA pricing and billing rules

BUILDORA has no customer-facing credit wallet, credit packages, or per-operation credit deductions.

## Forfait billing

1. **Construction forfait (one-time):** A customer submits a construction request. The administrator calculates a fixed USD quote exclusively from the administrator-controlled tariff grid. The exact scope, exclusions and total are shown before acceptance and payment.
2. **Application administration forfait (monthly):** Each application has its own monthly administration plan. A plan activates only the specific project paid for.

## Pricing controls

- Construction quote totals must remain between USD 1,000 and USD 15,000.
- Construction prices come only from the active administrator tariff grid. Never invent or hardcode a final construction price.
- Monthly administration plans are configured by the administrator; never invent a plan price.
- PayPal is the selected payment provider for both forfait types.
- The browser must never be trusted to report that a payment succeeded.
- Only a verified server-side PayPal capture may complete an order and activate its forfait.
- Expiration may suspend managed hosting for that project, but source code, versions and customer data must remain retained and exportable.
- The customer sees every payment as a forfait, not as credits or wallet balance.

## Legacy data

Previous credit-ledger tables are retained only for historical compatibility. They are not offered in the customer UI or available as a new PayPal purchase type.
