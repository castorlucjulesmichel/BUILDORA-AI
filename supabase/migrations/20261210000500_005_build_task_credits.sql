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
