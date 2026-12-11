-- BUILDORA AI core schema
-- PostgreSQL / Supabase-compatible. Apply only after creating a project database.
create extension if not exists pgcrypto;

create type public.project_status as enum ('draft','queued','building','ready','failed','archived');
create type public.build_task_status as enum ('queued','running','succeeded','failed','cancelled');
create type public.credit_transaction_type as enum ('purchase','grant','usage','refund','adjustment');
create type public.app_subscription_status as enum ('inactive','trialing','active','past_due','suspended','cancelled');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  preferred_language text not null default 'fr' check (preferred_language in ('fr','en','ht','es')),
  role text not null default 'user' check (role in ('user','admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  description text not null default '',
  status public.project_status not null default 'draft',
  target_platforms text[] not null default array['web']::text[],
  preferred_language text not null default 'fr' check (preferred_language in ('fr','en','ht','es')),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index projects_owner_updated_idx on public.projects(owner_id, updated_at desc);

create table public.project_versions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  version_number integer not null check (version_number > 0),
  label text not null default 'Version',
  source_manifest jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique(project_id, version_number)
);

create table public.project_files (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.project_versions(id) on delete cascade,
  file_path text not null check (char_length(file_path) between 1 and 500),
  storage_key text not null,
  content_type text not null default 'text/plain',
  byte_size bigint not null default 0 check (byte_size >= 0),
  sha256 text,
  created_at timestamptz not null default now(),
  unique(version_id, file_path)
);

create table public.build_tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  task_type text not null check (task_type in ('generate','modify','test','repair','web_build','android_build','deploy')),
  status public.build_task_status not null default 'queued',
  input jsonb not null default '{}'::jsonb,
  result jsonb,
  error_code text,
  error_message text,
  credits_reserved integer not null default 0 check (credits_reserved >= 0),
  credits_charged integer not null default 0 check (credits_charged >= 0),
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);
create index build_tasks_owner_created_idx on public.build_tasks(owner_id, created_at desc);

create table public.credit_wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  balance integer not null default 0 check (balance >= 0),
  updated_at timestamptz not null default now()
);

create table public.credit_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  transaction_type public.credit_transaction_type not null,
  amount integer not null check (amount <> 0),
  balance_after integer not null check (balance_after >= 0),
  description text not null,
  reference_type text,
  reference_id uuid,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index credit_transactions_user_created_idx on public.credit_transactions(user_id, created_at desc);

create table public.app_subscriptions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null unique references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  status public.app_subscription_status not null default 'inactive',
  plan_code text,
  amount_minor integer check (amount_minor is null or amount_minor >= 0),
  currency char(3) not null default 'USD',
  current_period_start timestamptz,
  current_period_end timestamptz,
  paypal_subscription_id text unique,
  suspended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index app_subscriptions_owner_idx on public.app_subscriptions(owner_id);

create table public.payment_orders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  purpose text not null check (purpose in ('credit_pack','app_subscription')),
  project_id uuid references public.projects(id) on delete set null,
  provider text not null default 'paypal' check (provider = 'paypal'),
  provider_order_id text unique,
  amount_minor integer not null check (amount_minor > 0),
  currency char(3) not null default 'USD',
  status text not null default 'created' check (status in ('created','pending','completed','failed','refunded','cancelled')),
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.admin_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- Enable row-level security on all user-facing tables.
alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.project_versions enable row level security;
alter table public.project_files enable row level security;
alter table public.build_tasks enable row level security;
alter table public.credit_wallets enable row level security;
alter table public.credit_transactions enable row level security;
alter table public.app_subscriptions enable row level security;
alter table public.payment_orders enable row level security;
alter table public.admin_settings enable row level security;

create policy "profiles_select_own" on public.profiles for select using (auth.uid() = id);
create policy "profiles_update_own" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);
create policy "projects_select_own" on public.projects for select using (auth.uid() = owner_id);
create policy "projects_insert_own" on public.projects for insert with check (auth.uid() = owner_id);
create policy "projects_update_own" on public.projects for update using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "projects_delete_own" on public.projects for delete using (auth.uid() = owner_id);

create policy "versions_access_through_project" on public.project_versions for all
using (exists(select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()))
with check (exists(select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()));

create policy "files_access_through_version" on public.project_files for all
using (exists(select 1 from public.project_versions v join public.projects p on p.id=v.project_id where v.id=version_id and p.owner_id=auth.uid()))
with check (exists(select 1 from public.project_versions v join public.projects p on p.id=v.project_id where v.id=version_id and p.owner_id=auth.uid()));

create policy "build_tasks_select_own" on public.build_tasks for select using (auth.uid() = owner_id);
create policy "wallet_select_own" on public.credit_wallets for select using (auth.uid() = user_id);
create policy "credit_history_select_own" on public.credit_transactions for select using (auth.uid() = user_id);
create policy "subscriptions_select_own" on public.app_subscriptions for select using (auth.uid() = owner_id);
create policy "payment_orders_select_own" on public.payment_orders for select using (auth.uid() = owner_id);

-- No client-side insert/update policies for balances, payment verification, subscriptions,
-- admin settings or build execution. Those operations must go through trusted server functions.
-- Never expose the service-role key in browser code.
