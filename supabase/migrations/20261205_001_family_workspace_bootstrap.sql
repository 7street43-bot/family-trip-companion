-- Rename the local variable to disambiguate the membership ON CONFLICT column.
create or replace function public.ensure_personal_family_workspace(workspace_name text default '我的家庭')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_workspace_id uuid;
  safe_name text;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;

  safe_name := coalesce(nullif(trim(workspace_name), ''), '我的家庭');
  if char_length(safe_name) > 80 then
    raise exception 'workspace name too long';
  end if;

  select w.id into v_workspace_id
  from public.family_workspaces w
  where w.created_by = uid and w.is_primary
  limit 1;

  if v_workspace_id is null then
    begin
      insert into public.family_workspaces(name, created_by, is_primary)
      values (safe_name, uid, true)
      returning id into v_workspace_id;
    exception when unique_violation then
      select w.id into v_workspace_id
      from public.family_workspaces w
      where w.created_by = uid and w.is_primary
      limit 1;
    end;
  end if;

  insert into public.family_workspace_members(workspace_id, user_id, role)
  values (v_workspace_id, uid, 'owner')
  on conflict (workspace_id, user_id) do update
    set role = 'owner';

  return v_workspace_id;
end;
$$;
