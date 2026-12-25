-- Family Trip Companion｜Family Workspace sharing
-- v1.9 hardened preview candidate. NOT applied to production until an approved promotion.
-- The one-time code is identity-bound to a verified email and only its digest is stored.
-- Design goals:
-- 1) owner creates a short-lived single-use invite token
-- 2) signed-in family member redeems it and becomes a member
-- 3) no direct client writes to memberships or invites
-- 4) all privileged RPCs authenticate and authorize explicitly

create table if not exists public.family_workspace_invites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.family_workspaces(id) on delete cascade,
  invite_token_hash bytea not null unique,
  invited_email text not null,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  redeemed_by uuid references auth.users(id) on delete set null,
  redeemed_at timestamptz,
  revoked_at timestamptz,
  constraint family_workspace_invites_expiry_valid check (expires_at > created_at),
  constraint family_workspace_invites_redeem_pair check (
    (redeemed_by is null and redeemed_at is null)
    or redeemed_at is not null
  )
);

create index if not exists family_workspace_invites_workspace_created_idx
  on public.family_workspace_invites (workspace_id, created_at desc);
create index if not exists family_workspace_invites_active_token_idx
  on public.family_workspace_invites (invite_token_hash)
  where redeemed_at is null and revoked_at is null;

alter table public.family_workspace_invites enable row level security;
revoke all on public.family_workspace_invites from public, anon, authenticated;

-- Owners can create one-time invites valid for 1..168 hours.
create or replace function public.family_create_invite(
  p_workspace_id uuid,
  p_invited_email text,
  p_valid_hours integer default 24
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  invite_row public.family_workspace_invites%rowtype;
  v_email text := lower(trim(coalesce(p_invited_email,'')));
  v_token uuid := gen_random_uuid();
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if not private.is_family_workspace_owner(p_workspace_id) then
    raise exception 'workspace owner required';
  end if;
  if p_valid_hours is null or p_valid_hours < 1 or p_valid_hours > 168 then
    raise exception 'invalid invite validity';
  end if;

  if char_length(v_email) > 254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'invite email invalid';
  end if;
  if exists (select 1 from auth.users u where u.id=uid and lower(u.email)=v_email) then
    raise exception 'invite own account';
  end if;
  -- Serialize owner issuance per workspace; older still-active codes for the
  -- same intended identity are automatically revoked.
  perform 1 from public.family_workspaces w where w.id=p_workspace_id for update;
  if not private.is_family_workspace_owner(p_workspace_id) then
    raise exception 'workspace owner required';
  end if;
  if exists (select 1 from public.family_workspace_members m join auth.users u on u.id=m.user_id
             where m.workspace_id=p_workspace_id and lower(u.email)=v_email) then
    raise exception 'already family member';
  end if;
  update public.family_workspace_invites i set revoked_at=now()
    where i.workspace_id=p_workspace_id and i.invited_email=v_email
      and i.redeemed_at is null and i.revoked_at is null;
  insert into public.family_workspace_invites(
    workspace_id, created_by, expires_at, invited_email, invite_token_hash
  ) values (
    p_workspace_id, uid, now() + make_interval(hours => p_valid_hours), v_email,
    pg_catalog.sha256(pg_catalog.convert_to(v_token::text,'UTF8'))
  ) returning * into invite_row;

  return jsonb_build_object(
    'status','created',
    'inviteId',invite_row.id,
    'token',v_token,
    'workspaceId',invite_row.workspace_id,
    'expiresAt',invite_row.expires_at
  );
end;
$$;

-- A signed-in user redeems a valid invite and joins the owner's workspace.
create or replace function public.family_redeem_invite(p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  invite_row public.family_workspace_invites%rowtype;
  workspace_name text;
  v_email text;
  v_workspace uuid;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if p_token is null then
    raise exception 'invite token required';
  end if;

  select i.workspace_id into v_workspace
    from public.family_workspace_invites i
    where i.invite_token_hash = pg_catalog.sha256(pg_catalog.convert_to(p_token::text,'UTF8'));
  if v_workspace is null then raise exception 'invite invalid'; end if;
  -- All membership-changing RPCs take workspace lock before invite/member
  -- locks. Concurrent issuance, redemption, revocation and removal serialize.
  perform 1 from public.family_workspaces w where w.id=v_workspace for update;
  select * into invite_row
  from public.family_workspace_invites i
  where i.invite_token_hash = pg_catalog.sha256(pg_catalog.convert_to(p_token::text,'UTF8'))
  for update;

  if not found then
    raise exception 'invite invalid';
  end if;
  if invite_row.revoked_at is not null then
    raise exception 'invite revoked';
  end if;
  -- Never trust client metadata or email typed into the join form. Only the
  -- Auth-owned, verified email of the current authenticated user may redeem.
  select lower(u.email) into v_email from auth.users u
    where u.id=uid and u.email_confirmed_at is not null;
  if v_email is null or v_email <> invite_row.invited_email then
    raise exception 'invite account mismatch';
  end if;
  if not exists (select 1 from public.family_workspace_members m
      where m.workspace_id=invite_row.workspace_id and m.user_id=invite_row.created_by and m.role='owner') then
    raise exception 'invite revoked';
  end if;
  if invite_row.redeemed_at is not null then
    -- Same authenticated identity may retry after a local switching failure;
    -- removal/revocation cannot be undone by repeating the old code.
    if invite_row.redeemed_by=uid and exists (select 1 from public.family_workspace_members m
       where m.workspace_id=invite_row.workspace_id and m.user_id=uid) then
      select w.name into workspace_name from public.family_workspaces w where w.id=invite_row.workspace_id;
      return jsonb_build_object('status','already_joined','workspaceId',invite_row.workspace_id,'workspaceName',workspace_name,'role','member');
    end if;
    raise exception 'invite already used';
  end if;
  if invite_row.expires_at <= now() then
    raise exception 'invite expired';
  end if;

  insert into public.family_workspace_members(workspace_id, user_id, role)
  values (invite_row.workspace_id, uid, 'member')
  on conflict (workspace_id, user_id) do nothing;

  update public.family_workspace_invites
  set redeemed_by = uid,
      redeemed_at = now()
  where id = invite_row.id;

  select w.name into workspace_name
  from public.family_workspaces w
  where w.id = invite_row.workspace_id;

  return jsonb_build_object(
    'status','joined',
    'workspaceId',invite_row.workspace_id,
    'workspaceName',workspace_name,
    'role','member'
  );
end;
$$;

create or replace function public.family_revoke_invite(p_invite_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  invite_row public.family_workspace_invites%rowtype;
  v_workspace uuid;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;

  select i.workspace_id into v_workspace from public.family_workspace_invites i where i.id=p_invite_id;
  if v_workspace is null or not private.is_family_workspace_owner(v_workspace) then
    raise exception 'workspace owner required';
  end if;
  perform 1 from public.family_workspaces w where w.id=v_workspace for update;
  select * into invite_row
  from public.family_workspace_invites i
  where i.id = p_invite_id
  for update;

  if not found then
    raise exception 'invite not found';
  end if;
  if not private.is_family_workspace_owner(invite_row.workspace_id) then
    raise exception 'workspace owner required';
  end if;
  if invite_row.redeemed_at is not null then
    raise exception 'invite already used';
  end if;

  update public.family_workspace_invites
  set revoked_at = coalesce(revoked_at, now())
  where id = p_invite_id;

  return jsonb_build_object('status','revoked','inviteId',p_invite_id);
end;
$$;

-- Owner may remove members, but never the owner row.
create or replace function public.family_remove_member(
  p_workspace_id uuid,
  p_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  target_role text;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if not private.is_family_workspace_owner(p_workspace_id) then
    raise exception 'workspace owner required';
  end if;
  if p_user_id is null then
    raise exception 'member required';
  end if;

  perform 1 from public.family_workspaces w where w.id=p_workspace_id for update;
  if not private.is_family_workspace_owner(p_workspace_id) then raise exception 'workspace owner required'; end if;
  select m.role into target_role
  from public.family_workspace_members m
  where m.workspace_id = p_workspace_id and m.user_id = p_user_id;

  if not found then
    raise exception 'member not found';
  end if;
  if target_role = 'owner' then
    raise exception 'cannot remove owner';
  end if;

  -- Revoke old pending codes for this identity before removing membership;
  -- a redeemed code cannot rejoin after removal.
  update public.family_workspace_invites i set revoked_at=coalesce(i.revoked_at,now())
    where i.workspace_id=p_workspace_id and i.redeemed_at is null
      and i.invited_email=(select lower(email) from auth.users where id=p_user_id);
  delete from public.family_workspace_members
  where workspace_id = p_workspace_id and user_id = p_user_id;

  return jsonb_build_object('status','removed','workspaceId',p_workspace_id,'userId',p_user_id);
end;
$$;

-- A non-owner member can leave a shared family workspace.
create or replace function public.family_leave_workspace(p_workspace_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  current_role text;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;

  perform 1 from public.family_workspaces w where w.id=p_workspace_id for update;
  select m.role into current_role
  from public.family_workspace_members m
  where m.workspace_id = p_workspace_id and m.user_id = uid;

  if not found then
    raise exception 'workspace membership not found';
  end if;
  if current_role = 'owner' then
    raise exception 'owner cannot leave primary workspace';
  end if;

  update public.family_workspace_invites i set revoked_at=coalesce(i.revoked_at,now())
    where i.workspace_id=p_workspace_id and i.redeemed_at is null
      and i.invited_email=(select lower(email) from auth.users where id=uid);
  delete from public.family_workspace_members
  where workspace_id = p_workspace_id and user_id = uid;

  return jsonb_build_object('status','left','workspaceId',p_workspace_id);
end;
$$;

revoke all on function public.family_create_invite(uuid,text,integer) from public, anon, authenticated;
revoke all on function public.family_redeem_invite(uuid) from public, anon, authenticated;
revoke all on function public.family_revoke_invite(uuid) from public, anon, authenticated;
revoke all on function public.family_remove_member(uuid,uuid) from public, anon, authenticated;
revoke all on function public.family_leave_workspace(uuid) from public, anon, authenticated;

grant execute on function public.family_create_invite(uuid,text,integer) to authenticated;
grant execute on function public.family_redeem_invite(uuid) to authenticated;
grant execute on function public.family_revoke_invite(uuid) to authenticated;
grant execute on function public.family_remove_member(uuid,uuid) to authenticated;
grant execute on function public.family_leave_workspace(uuid) to authenticated;


-- Owner-only management list: never returns a token or token digest.
create or replace function public.family_list_invites(p_workspace_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not private.is_family_workspace_owner(p_workspace_id) then
    raise exception 'workspace owner required';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'email',i.invited_email,
    'expiresAt',i.expires_at,'createdAt',i.created_at) order by i.created_at desc)
    from public.family_workspace_invites i
    where i.workspace_id=p_workspace_id and i.revoked_at is null and i.redeemed_at is null and i.expires_at>now()),'[]'::jsonb);
end;
$$;
create or replace function public.family_list_members(p_workspace_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not private.is_family_workspace_owner(p_workspace_id) then
    raise exception 'workspace owner required';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('userId',m.user_id,'email',u.email,'role',m.role)
    order by case when m.role='owner' then 0 else 1 end,m.created_at)
    from public.family_workspace_members m join auth.users u on u.id=m.user_id
    where m.workspace_id=p_workspace_id),'[]'::jsonb);
end;
$$;
revoke all on function public.family_list_invites(uuid) from public,anon,authenticated;
revoke all on function public.family_list_members(uuid) from public,anon,authenticated;
grant execute on function public.family_list_invites(uuid) to authenticated;
grant execute on function public.family_list_members(uuid) to authenticated;
