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
