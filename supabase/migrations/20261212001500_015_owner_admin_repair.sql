-- Ensure the designated BUILDORA owner receives admin access whether the account
-- existed before or is registered after this migration. No other email is elevated.
update public.profiles p
set role = 'admin', updated_at = now()
from auth.users u
where u.id = p.id
  and lower(u.email) = lower('castormystro@gmail.com');

create or replace function public.buildora_handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, preferred_language, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'display_name', new.raw_user_meta_data ->> 'full_name'),
    case when new.raw_user_meta_data ->> 'preferred_language' in ('fr','en','ht','es')
      then new.raw_user_meta_data ->> 'preferred_language' else 'fr' end,
    case when lower(coalesce(new.email, '')) = lower('castormystro@gmail.com')
      then 'admin' else 'user' end
  )
  on conflict (id) do update
    set role = case when lower(coalesce(new.email, '')) = lower('castormystro@gmail.com')
      then 'admin' else public.profiles.role end,
      updated_at = now();

  insert into public.credit_wallets (user_id, balance)
  values (new.id, 0)
  on conflict (user_id) do nothing;

  return new;
end;
$$;
