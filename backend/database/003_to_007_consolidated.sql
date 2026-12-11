-- BUILDORA AI consolidated setup: migrations 003 through 007.
-- Run only after 001_initial_schema.sql and 002_auth_bootstrap.sql succeeded.
-- Safe to re-run for these migrations; does not drop customer data or tables.

-- ===== 003_security_hardening.sql =====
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


-- ===== 004_pricing_catalog.sql =====
-- BUILDORA AI pricing catalog.
-- Prices are deliberately not hard-coded: an administrator must configure them.
create table if not exists public.credit_packages (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9_-]{2,40}$'),
  name jsonb not null default '{}'::jsonb,
  credits integer not null check (credits > 0),
  price_minor integer not null check (price_minor > 0),
  currency char(3) not null default 'USD',
  enabled boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.build_operation_prices (
  operation_code text primary key check (operation_code in ('generate','modify','test','repair','web_build','android_build','deploy')),
  credit_cost integer not null check (credit_cost >= 0),
  enabled boolean not null default false,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.credit_packages enable row level security;
alter table public.build_operation_prices enable row level security;
-- No client write/read policies. Public catalog reads will be exposed through a
-- purpose-built Edge Function after admin pricing has been configured.
alter table public.payment_orders
  add column if not exists credit_package_id uuid references public.credit_packages(id) on delete restrict;

drop trigger if exists credit_packages_updated_at on public.credit_packages;
create trigger credit_packages_updated_at before update on public.credit_packages
for each row execute procedure public.buildora_set_updated_at();

drop trigger if exists build_operation_prices_updated_at on public.build_operation_prices;
create trigger build_operation_prices_updated_at before update on public.build_operation_prices
for each row execute procedure public.buildora_set_updated_at();

insert into public.build_operation_prices(operation_code, credit_cost, enabled)
values
  ('generate',0,false),
  ('modify',0,false),
  ('test',0,false),
  ('repair',0,false),
  ('web_build',0,false),
  ('android_build',0,false),
  ('deploy',0,false)
on conflict (operation_code) do nothing;

comment on table public.credit_packages is 'Admin-managed PayPal credit packs. Disabled until price and credit amount are reviewed.';
comment on table public.build_operation_prices is 'Admin-managed operation costs in construction credits; disabled until configured.';


-- ===== 005_build_task_credits.sql =====
-- Atomic credit reservation for build jobs.
-- These RPCs are intended for trusted Edge Functions using the service-role key only.
create or replace function public.buildora_reserve_task(
  p_user_id uuid,
  p_project_id uuid,
  p_task_type text,
  p_input jsonb,
  p_credit_cost integer
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance integer;
  v_task_id uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_credit_cost < 0 then raise exception 'invalid_credit_cost'; end if;
  if p_task_type not in ('generate','modify','test','repair','web_build','android_build','deploy') then
    raise exception 'invalid_task_type';
  end if;
  if not exists(select 1 from public.projects where id=p_project_id and owner_id=p_user_id) then
    raise exception 'project_not_owned' using errcode = '42501';
  end if;

  select balance into v_balance from public.credit_wallets where user_id=p_user_id for update;
  if v_balance is null then raise exception 'credit_wallet_missing'; end if;
  if v_balance < p_credit_cost then raise exception 'insufficient_credits' using errcode = 'P0001'; end if;

  update public.credit_wallets set balance=balance-p_credit_cost where user_id=p_user_id;
  if p_credit_cost > 0 then
    insert into public.credit_transactions(user_id,transaction_type,amount,balance_after,description,reference_type)
    values(p_user_id,'usage',-p_credit_cost,v_balance-p_credit_cost,'Reserved credits for build task','build_task');
  end if;

  insert into public.build_tasks(project_id,owner_id,task_type,input,status,credits_reserved)
  values(p_project_id,p_user_id,p_task_type,coalesce(p_input,'{}'::jsonb),'queued',p_credit_cost)
  returning id into v_task_id;
  return v_task_id;
end;
$$;

create or replace function public.buildora_refund_failed_task(
  p_task_id uuid,
  p_error_code text,
  p_error_message text
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_task public.build_tasks%rowtype;
  v_refund integer;
  v_balance integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  select * into v_task from public.build_tasks where id=p_task_id for update;
  if not found then raise exception 'task_not_found'; end if;
  if v_task.status in ('succeeded','failed','cancelled') then return false; end if;
  v_refund := greatest(v_task.credits_reserved-v_task.credits_charged,0);
  if v_refund > 0 then
    update public.credit_wallets set balance=balance+v_refund where user_id=v_task.owner_id returning balance into v_balance;
    insert into public.credit_transactions(user_id,transaction_type,amount,balance_after,description,reference_type,reference_id)
    values(v_task.owner_id,'refund',v_refund,v_balance,'Refund for failed build task','build_task',v_task.id);
  end if;
  update public.build_tasks set status='failed',error_code=p_error_code,error_message=left(p_error_message,1000),finished_at=now()
  where id=p_task_id;
  return true;
end;
$$;

create or replace function public.buildora_complete_task(
  p_task_id uuid,
  p_result jsonb
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_task public.build_tasks%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  select * into v_task from public.build_tasks where id=p_task_id for update;
  if not found then raise exception 'task_not_found'; end if;
  if v_task.status <> 'running' then return false; end if;
  update public.build_tasks set status='succeeded',result=coalesce(p_result,'{}'::jsonb),
    credits_charged=credits_reserved,finished_at=now() where id=p_task_id;
  return true;
end;
$$;

revoke all on function public.buildora_reserve_task(uuid,uuid,text,jsonb,integer) from public, anon, authenticated;
revoke all on function public.buildora_refund_failed_task(uuid,text,text) from public, anon, authenticated;
revoke all on function public.buildora_complete_task(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.buildora_reserve_task(uuid,uuid,text,jsonb,integer) to service_role;
grant execute on function public.buildora_refund_failed_task(uuid,text,text) to service_role;
grant execute on function public.buildora_complete_task(uuid,jsonb) to service_role;


-- ===== 006_private_project_storage.sql =====
-- Private object storage for generated customer source files.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'buildora-project-files',
  'buildora-project-files',
  false,
  10485760,
  array['text/plain','text/html','text/css','text/javascript','application/json','application/xml','image/svg+xml','image/png','image/jpeg','image/webp','application/pdf','application/zip']
)
on conflict (id) do update set public=false, file_size_limit=10485760;

-- Object names must start with the authenticated owner's UUID.
-- Only the owner may read their own project files. Upload/delete are server-only.
drop policy if exists "buildora_read_own_project_files" on storage.objects;
create policy "buildora_read_own_project_files"
on storage.objects for select to authenticated
using (
  bucket_id='buildora-project-files'
  and (storage.foldername(name))[1] = auth.uid()::text
);

comment on table storage.buckets is 'BUILDORA generated source and project assets are private; Edge Functions write using service role.';


-- ===== 007_admin_pricing_access.sql =====
-- BUILDORA AI: admin-only pricing controls and per-app administration plans.
-- Apply after migrations 001-006. Never allow customer clients to edit prices.
create table if not exists public.app_admin_plans (
  code text primary key check (code ~ '^[a-z0-9_-]{2,40}$'),
  name jsonb not null default '{}'::jsonb,
  monthly_price_minor integer not null check (monthly_price_minor > 0),
  currency char(3) not null default 'USD',
  enabled boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.app_admin_plans enable row level security;

-- Admins may manage catalog and settings; ordinary users have no direct access.
drop policy if exists "admins manage credit packages" on public.credit_packages;
create policy "admins manage credit packages" on public.credit_packages
for all to authenticated
using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'))
with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

drop policy if exists "admins manage operation prices" on public.build_operation_prices;
create policy "admins manage operation prices" on public.build_operation_prices
for all to authenticated
using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'))
with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

drop policy if exists "admins manage app admin plans" on public.app_admin_plans;
create policy "admins manage app admin plans" on public.app_admin_plans
for all to authenticated
using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'))
with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

drop policy if exists "admins manage admin settings" on public.admin_settings;
create policy "admins manage admin settings" on public.admin_settings
for all to authenticated
using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'))
with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

drop trigger if exists app_admin_plans_updated_at on public.app_admin_plans;
create trigger app_admin_plans_updated_at before update on public.app_admin_plans
for each row execute procedure public.buildora_set_updated_at();

comment on table public.app_admin_plans is 'Admin-managed monthly administration fee for each customer app; separate from BUILDORA construction credits.';
