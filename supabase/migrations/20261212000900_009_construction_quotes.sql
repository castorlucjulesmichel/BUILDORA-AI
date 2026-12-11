-- BUILDORA construction quote and contract foundation.
-- All customer quotes are USD and constrained to the approved range.
create table public.construction_tariffs (
  code text primary key check (code ~ '^[a-z0-9_-]{2,50}$'),
  label jsonb not null default '{}'::jsonb,
  description jsonb not null default '{}'::jsonb,
  price_minor integer not null check (price_minor >= 0),
  enabled boolean not null default false,
  sort_order integer not null default 0,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.construction_quote_requests (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  project_name text not null check (char_length(project_name) between 1 and 120),
  description text not null check (char_length(description) between 30 and 12000),
  requested_features jsonb not null default '[]'::jsonb,
  status text not null default 'submitted'
    check (status in ('submitted','quoted','accepted','declined','paid','building','testing','completed','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index construction_quote_requests_owner_idx
  on public.construction_quote_requests(owner_id, created_at desc);

create table public.construction_quotes (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique references public.construction_quote_requests(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  amount_minor integer not null check (amount_minor between 100000 and 1500000),
  currency char(3) not null default 'USD' check (currency = 'USD'),
  scope_of_work text not null check (char_length(scope_of_work) between 30 and 12000),
  exclusions text not null default '',
  revision_policy text not null default 'Corrections incluses uniquement dans le périmètre du contrat.',
  status text not null default 'offered'
    check (status in ('offered','accepted','declined','paid','building','testing','completed','cancelled')),
  tariff_snapshot jsonb not null default '[]'::jsonb,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index construction_quotes_owner_idx on public.construction_quotes(owner_id, created_at desc);

create table public.construction_quote_change_requests (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.construction_quotes(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  description text not null check (char_length(description) between 10 and 5000),
  in_scope boolean,
  status text not null default 'submitted'
    check (status in ('submitted','included','new_quote_required','completed','rejected')),
  created_at timestamptz not null default now()
);

alter table public.construction_tariffs enable row level security;
alter table public.construction_quote_requests enable row level security;
alter table public.construction_quotes enable row level security;
alter table public.construction_quote_change_requests enable row level security;

create policy "quote_requests_select_own" on public.construction_quote_requests
  for select using (auth.uid() = owner_id);
create policy "quote_requests_insert_own" on public.construction_quote_requests
  for insert with check (auth.uid() = owner_id);
create policy "quotes_select_own" on public.construction_quotes
  for select using (auth.uid() = owner_id);
create policy "quote_changes_select_own" on public.construction_quote_change_requests
  for select using (auth.uid() = owner_id);
create policy "quote_changes_insert_own" on public.construction_quote_change_requests
  for insert with check (
    auth.uid() = owner_id and exists (
      select 1 from public.construction_quotes q
      where q.id = quote_id and q.owner_id = auth.uid()
    )
  );

create trigger construction_tariffs_updated_at before update on public.construction_tariffs
  for each row execute procedure public.buildora_set_updated_at();
create trigger construction_quote_requests_updated_at before update on public.construction_quote_requests
  for each row execute procedure public.buildora_set_updated_at();
create trigger construction_quotes_updated_at before update on public.construction_quotes
  for each row execute procedure public.buildora_set_updated_at();

comment on table public.construction_tariffs is
  'Administrator-controlled USD construction tariff grid. Quotes must be derived from enabled rows.';
comment on table public.construction_quotes is
  'Immutable customer-facing quote and contract scope. USD 1,000 to 15,000 only.';
