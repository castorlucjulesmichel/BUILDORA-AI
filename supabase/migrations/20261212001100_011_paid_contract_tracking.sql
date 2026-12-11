-- Paid construction contracts get a real project record and a customer-visible progress timeline.
create table public.construction_contract_events (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.construction_quotes(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  stage text not null check (stage in ('building','testing','completed','paused')),
  title text not null check (char_length(title) between 3 and 160),
  details text not null default '' check (char_length(details) <= 5000),
  created_at timestamptz not null default now()
);
create index construction_contract_events_quote_idx on public.construction_contract_events(quote_id,created_at);
alter table public.construction_contract_events enable row level security;
create policy "contract_events_select_own" on public.construction_contract_events
 for select using (auth.uid()=owner_id);

create or replace function public.buildora_start_paid_contract()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_project_id uuid; v_quote public.construction_quotes%rowtype;
begin
 if new.status='paid' and old.status is distinct from 'paid' then
  select * into v_quote from public.construction_quotes where request_id=new.id and owner_id=new.owner_id;
  if not found then raise exception 'paid_contract_quote_missing'; end if;
  v_project_id:=new.project_id;
  if v_project_id is null then
   insert into public.projects(owner_id,name,description,status,target_platforms,preferred_language)
   values(new.owner_id,new.project_name,new.description,'building',array['web','android']::text[],'fr')
   returning id into v_project_id;
   insert into public.project_versions(project_id,version_number,label,source_manifest,created_by)
   values(v_project_id,1,'Cahier des charges initial',jsonb_build_object('generator','buildora-contract','state','specification_only','quote_id',v_quote.id),new.owner_id);
   update public.construction_quote_requests set project_id=v_project_id,status='building',updated_at=now() where id=new.id;
  else
   update public.construction_quote_requests set status='building',updated_at=now() where id=new.id;
  end if;
  update public.construction_quotes set status='building',updated_at=now() where id=v_quote.id;
  insert into public.construction_contract_events(quote_id,owner_id,stage,title,details)
  values(v_quote.id,new.owner_id,'building','Paiement confirmé — dossier de construction ouvert',
   'Le paiement du contrat a été confirmé. Le projet BUILDORA est créé et son avancement sera publié dans cet espace.');
 end if;
 return new;
end $$;
drop trigger if exists construction_paid_contract_start on public.construction_quote_requests;
create trigger construction_paid_contract_start after update of status on public.construction_quote_requests
for each row execute procedure public.buildora_start_paid_contract();
