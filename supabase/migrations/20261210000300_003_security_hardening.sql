-- Prevent a customer from promoting their own profile to administrator.
-- Only trusted service-role operations may change the role field.
create or replace function public.prevent_self_role_change()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if new.role is distinct from old.role and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'profile_role_change_forbidden' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_protect_role on public.profiles;
create trigger profiles_protect_role
before update on public.profiles
for each row execute function public.prevent_self_role_change();

-- Keep server-controlled financial records immutable to normal authenticated clients.
-- RLS intentionally has no INSERT/UPDATE/DELETE policies on these tables.
comment on table public.credit_wallets is 'Balance changes only through trusted server-side payment and credit functions.';
comment on table public.credit_transactions is 'Append-only ledger; never accept client-submitted balances.';
comment on table public.payment_orders is 'PayPal orders must be verified server-side before being marked completed.';
comment on table public.admin_settings is 'Private configuration; access only from trusted server-side admin functions.';
