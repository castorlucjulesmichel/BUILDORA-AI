-- Create profile and empty credit wallet automatically when a new auth user registers.
create or replace function public.buildora_handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, preferred_language)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'display_name', new.raw_user_meta_data ->> 'full_name'),
    case when new.raw_user_meta_data ->> 'preferred_language' in ('fr','en','ht','es')
      then new.raw_user_meta_data ->> 'preferred_language' else 'fr' end
  )
  on conflict (id) do nothing;

  insert into public.credit_wallets (user_id, balance)
  values (new.id, 0)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created_buildora on auth.users;
create trigger on_auth_user_created_buildora
after insert on auth.users
for each row execute procedure public.buildora_handle_new_user();

create or replace function public.buildora_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_updated_at on public.profiles;
create trigger profiles_updated_at before update on public.profiles
for each row execute procedure public.buildora_set_updated_at();

drop trigger if exists projects_updated_at on public.projects;
create trigger projects_updated_at before update on public.projects
for each row execute procedure public.buildora_set_updated_at();

drop trigger if exists wallets_updated_at on public.credit_wallets;
create trigger wallets_updated_at before update on public.credit_wallets
for each row execute procedure public.buildora_set_updated_at();

drop trigger if exists subscriptions_updated_at on public.app_subscriptions;
create trigger subscriptions_updated_at before update on public.app_subscriptions
for each row execute procedure public.buildora_set_updated_at();
