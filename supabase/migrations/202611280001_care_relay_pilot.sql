create table public.care_workspaces (
  id uuid primary key default gen_random_uuid(),
  state jsonb not null check (jsonb_typeof(state) = 'object'),
  revision bigint not null default 0,
  updated_at timestamptz not null default now()
);

create table public.care_memberships (
  workspace_id uuid not null references public.care_workspaces on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role text not null check (role in ('clinician', 'patient', 'caregiver1', 'caregiver2')),
  primary key (workspace_id, user_id),
  unique (workspace_id, role),
  unique (user_id)
);

create table public.care_invitations (
  token_hash text primary key,
  workspace_id uuid not null references public.care_workspaces on delete cascade,
  role text not null check (role in ('patient', 'caregiver1', 'caregiver2')),
  email text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  used_at timestamptz
);

create table public.care_provider_usage (
  user_id uuid not null references auth.users on delete cascade,
  feature text not null check (feature in ('voice', 'extract')),
  day_utc date not null,
  requests integer not null check (requests > 0),
  primary key (user_id, feature, day_utc)
);

alter table public.care_workspaces enable row level security;
alter table public.care_memberships enable row level security;
alter table public.care_invitations enable row level security;
alter table public.care_provider_usage enable row level security;
revoke all on public.care_workspaces, public.care_memberships, public.care_invitations, public.care_provider_usage
  from public, anon, authenticated;
grant select, insert, update, delete on public.care_workspaces, public.care_memberships, public.care_invitations, public.care_provider_usage
  to service_role;

create function public.care_commit_workspace(actor uuid, target uuid, expected_revision bigint, expected_role text, next_state jsonb)
returns boolean
language plpgsql set search_path = ''
as $$
begin
  perform 1 from public.care_memberships m
    where m.workspace_id = target and m.user_id = actor and m.role = expected_role
    for share;
  if not found then return false; end if;
  update public.care_workspaces w
    set state = next_state, revision = revision + 1, updated_at = now()
    where w.id = target and w.revision = expected_revision;
  return found;
end;
$$;

create function public.care_accept_invitation(actor uuid, verified_email text, invite_hash text)
returns boolean
language plpgsql set search_path = ''
as $$
declare
  invite public.care_invitations%rowtype;
begin
  select * into invite from public.care_invitations i
    where i.token_hash = invite_hash and i.email = lower(verified_email) and i.used_at is null and i.expires_at > now()
    for update;
  if not found then return false; end if;
  insert into public.care_memberships (workspace_id, user_id, role)
    values (invite.workspace_id, actor, invite.role)
    on conflict do nothing;
  if not found then return false; end if;
  update public.care_invitations set used_at = now()
    where token_hash = invite_hash;
  return true;
end;
$$;

create function public.care_create_workspace(actor uuid, initial_state jsonb)
returns uuid
language plpgsql set search_path = ''
as $$
declare
  new_id uuid;
begin
  insert into public.care_workspaces (state) values (initial_state) returning id into new_id;
  insert into public.care_memberships (workspace_id, user_id, role) values (new_id, actor, 'clinician');
  return new_id;
end;
$$;

create function public.care_reserve_provider_request(actor uuid, requested_feature text)
returns boolean
language plpgsql set search_path = ''
as $$
declare
  request_limit integer := case requested_feature when 'voice' then 50 when 'extract' then 20 else 0 end;
begin
  if request_limit = 0 then return false; end if;
  if not exists (
    select 1 from public.care_memberships m where m.user_id = actor
      and (requested_feature <> 'extract' or m.role = 'clinician')
  ) then return false; end if;
  insert into public.care_provider_usage as u (user_id, feature, day_utc, requests)
    values (actor, requested_feature, (now() at time zone 'UTC')::date, 1)
    on conflict (user_id, feature, day_utc) do update set requests = u.requests + 1
    where u.requests < request_limit;
  return found;
end;
$$;

revoke all on function public.care_commit_workspace(uuid, uuid, bigint, text, jsonb),
  public.care_accept_invitation(uuid, text, text), public.care_create_workspace(uuid, jsonb),
  public.care_reserve_provider_request(uuid, text)
  from public, anon, authenticated;
grant execute on function public.care_commit_workspace(uuid, uuid, bigint, text, jsonb),
  public.care_accept_invitation(uuid, text, text), public.care_create_workspace(uuid, jsonb),
  public.care_reserve_provider_request(uuid, text)
  to service_role;
