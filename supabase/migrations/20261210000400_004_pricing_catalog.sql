-- Ensure the shared timestamp trigger function exists even if the auth bootstrap migration
-- was previously marked applied before its function was created.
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

-- BUILDORA AI pricing catalog.
-- Prices are deliberately not hard-coded: an administrator must configure them.
create table public.credit_packages (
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

create table public.build_operation_prices (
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
  add column credit_package_id uuid references public.credit_packages(id) on delete restrict;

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
