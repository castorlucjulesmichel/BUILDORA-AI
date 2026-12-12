-- BUILDORA now sells forfaits only. Preserve old credit transactions as legacy history.
update public.payment_orders
set status = 'cancelled'
where purpose = 'credit_pack'
  and status in ('created', 'pending');

update public.payment_orders
set purpose = 'legacy_credit_pack'
where purpose = 'credit_pack';

alter table public.payment_orders
  drop constraint if exists payment_orders_purpose_check;

alter table public.payment_orders
  add constraint payment_orders_purpose_check
  check (purpose in ('app_subscription', 'construction_quote', 'legacy_credit_pack'));

-- Prevent old catalog entries from being sold again.
update public.credit_packages set enabled = false where enabled = true;
update public.build_operation_prices set enabled = false where enabled = true;

-- The application no longer reserves or deducts credits for build tasks.
revoke execute on function public.buildora_reserve_task(uuid, uuid, text, jsonb, integer)
  from public, anon, authenticated, service_role;
