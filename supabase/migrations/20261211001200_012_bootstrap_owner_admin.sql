-- Grant administrator privileges only to the explicitly designated BUILDORA owner account.
-- The email is matched against Supabase Auth; no client-side self-promotion is possible.
do $$
declare
  v_admin_id uuid;
begin
  select id into v_admin_id
  from auth.users
  where lower(email) = lower('castormystro@gmail.com')
  limit 1;

  if v_admin_id is null then
    raise notice 'BUILDORA admin account not found yet; no profile was changed.';
  else
    insert into public.profiles (id, role)
    values (v_admin_id, 'admin')
    on conflict (id) do update set role = 'admin', updated_at = now();
    raise notice 'BUILDORA administrator role assigned to the designated account.';
  end if;
end
$$;
