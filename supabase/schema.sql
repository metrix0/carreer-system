-- Career Radar single-owner workspace. Add the verified owner's email to private.owner_access separately.
create schema if not exists private;
revoke all on schema private from public;
create table private.owner_access(email text primary key check(email=lower(email)));
create function private.is_owner() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users u join private.owner_access o on o.email=lower(u.email) where u.id=(select auth.uid()) and u.email_confirmed_at is not null)
$$;
revoke all on function private.is_owner() from public;
grant usage on schema private to authenticated;
grant execute on function private.is_owner() to authenticated;
create type public.recruitment_stage as enum ('discovered','subscribed','screening','interview','offer','hired');
create table public.applications(
 id uuid primary key default gen_random_uuid(),source_key text unique not null,
 company text not null check(length(trim(company))>0),position text not null check(length(trim(position))>0),
 stage public.recruitment_stage not null default 'discovered',outcome text not null default 'active' check(outcome in ('active','rejected','closed','excluded')),
 score integer not null default 0 check(score between 0 and 100),salary text not null default 'UNKNOWN',remote text not null default 'Unverified',eligibility text not null default '',
 deadline date,source_url text not null default '',next_action text not null default '',responsible text not null default 'Agent',
 submitted_at timestamptz,submission_verified boolean not null default false,confirmation text not null default '',notes text not null default '',source_status text not null default '',source_data jsonb not null default '{}',
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 constraint confirmed_evidence check(not submission_verified or length(trim(confirmation))>0),
 constraint submission_time_verified check(submitted_at is null or submission_verified)
);
create table public.tasks(
 id uuid primary key default gen_random_uuid(),application_id uuid references public.applications(id) on delete cascade,
 title text not null check(length(trim(title))>0),status text not null default 'pending' check(status in ('pending','blocked','completed')),
 last_stage public.recruitment_stage,responsible text not null default 'Agent',deadline date,url text not null default '',notes text not null default '',
 created_at timestamptz not null default now(),completed_at timestamptz,
 gmail_thread_id text,
 constraint completion_consistent check((status='completed')=(completed_at is not null)),
 constraint tasks_gmail_thread_id_key unique (gmail_thread_id),
 constraint tasks_email_review_check check (
  (gmail_thread_id is null and application_id is not null and last_stage is not null)
  or (
   gmail_thread_id is not null
   and gmail_thread_id ~ '^[A-Za-z0-9_-]+$'
   and responsible = 'Candidate'
   and ((application_id is null) = (last_stage is null))
   and url ~ '^https://mail[.]google[.]com/mail/u/([0-9]+/|[?]authuser=[A-Za-z0-9._+%@-]+)#all/[A-Za-z0-9_-]+$'
   and split_part(url, '#all/', 2) = gmail_thread_id
  )
 )
);
create table public.stage_events(
 id uuid primary key default gen_random_uuid(),application_id uuid not null references public.applications(id) on delete cascade,
 from_stage public.recruitment_stage,to_stage public.recruitment_stage not null,event_type text not null default 'stage_changed',evidence text not null default '',created_at timestamptz not null default now()
);
create table private.import_snapshots(id uuid primary key default gen_random_uuid(),source text not null,records jsonb not null,imported_at timestamptz not null default now());
create index applications_outcome_stage on public.applications(outcome,stage);
create index applications_submitted_at on public.applications(submitted_at) where submission_verified;
create index tasks_application_id on public.tasks(application_id);
create index tasks_queue on public.tasks(status,last_stage,deadline);
create index stage_events_application_created on public.stage_events(application_id,created_at desc);
create function private.audit_application() returns trigger language plpgsql security definer set search_path='' as $$
begin
 new.updated_at=now();
 if TG_OP='INSERT' then
  insert into public.stage_events(application_id,to_stage,event_type,evidence) values(new.id,new.stage,'created',new.confirmation);
 elsif old.stage is distinct from new.stage or old.outcome is distinct from new.outcome or old.submission_verified is distinct from new.submission_verified then
  insert into public.stage_events(application_id,from_stage,to_stage,event_type,evidence) values(new.id,old.stage,new.stage,case when old.outcome is distinct from new.outcome then 'outcome_'||new.outcome else 'stage_changed' end,new.confirmation);
 end if;
 return new;
end $$;
revoke all on function private.audit_application() from public;
create trigger audit_application after insert or update on public.applications for each row execute function private.audit_application();
alter table public.applications enable row level security;
alter table public.tasks enable row level security;
alter table public.stage_events enable row level security;
alter table private.import_snapshots enable row level security;
revoke all on public.applications,public.tasks,public.stage_events,private.import_snapshots from anon,authenticated;
grant select,insert,update on public.applications,public.tasks to authenticated;
grant select on public.stage_events to authenticated;
create policy owner_select on public.applications for select to authenticated using((select private.is_owner()));
create policy owner_insert on public.applications for insert to authenticated with check((select private.is_owner()));
create policy owner_update on public.applications for update to authenticated using((select private.is_owner())) with check((select private.is_owner()));
create policy owner_select on public.tasks for select to authenticated using((select private.is_owner()));
create policy owner_insert on public.tasks for insert to authenticated with check((select private.is_owner()));
create policy owner_update on public.tasks for update to authenticated using((select private.is_owner())) with check((select private.is_owner()));
create policy owner_read on public.stage_events for select to authenticated using((select private.is_owner()));
-- Snapshots intentionally inaccessible through the client Data API.

create function private.touch_application() returns trigger language plpgsql set search_path='' as $$ begin new.updated_at=clock_timestamp();return new;end $$;
revoke all on function private.touch_application() from public;
create trigger touch_application before update on public.applications for each row execute function private.touch_application();
alter table public.applications add constraint progressed_requires_verified check(stage='discovered' or submission_verified);
create policy snapshot_no_client_access on private.import_snapshots for all to authenticated using(false) with check(false);

-- A live, owner-only projection of the existing encrypted knowledge record.
-- No second profile table and no client access to identity, pay history or Vault.
create or replace function private.read_candidate_knowledge()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  k jsonb;
  modified timestamptz;
begin
  if auth.uid() is null or not private.is_owner() then
    raise exception 'Workspace owner required' using errcode = '42501';
  end if;
  select decrypted_secret::jsonb, updated_at into k, modified
  from vault.decrypted_secrets where name = 'career_radar_candidate_answers';
  if k is null then
    raise exception 'Candidate knowledge is unavailable' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'updated_at', modified,
    'candidate', k->'candidate',
    'education', jsonb_build_object(
      'course', k#>'{education,course}',
      'university', k#>'{education,university}',
      'status', k#>'{education,status}',
      'graduation_year', k#>'{education,expected_graduation_year}'
    ),
    'background', jsonb_build_object(
      'en', k#>'{background,en}',
      'pt_br', k#>'{background,pt_br}'
    ),
    'preferences', jsonb_build_object(
      'remote', k#>'{eligibility,remote}',
      'hours_per_week', k#>'{availability,hours_per_week}',
      'immediate', k#>'{availability,immediate}',
      'contracts', coalesce(k#>'{availability,contracts}', '[]'::jsonb),
      'minimum_brl_monthly', k#>'{compensation,minimum_brl_monthly}',
      'desired_brl_monthly', k#>'{compensation,desired_brl_monthly}'
    ),
    'writing', jsonb_build_object(
      'guidance', k#>'{application_writing,guidance}',
      'strengths', coalesce((
        select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'key', s->'key', 'claim', s->'claim', 'usage', s->'usage',
          'current_metrics', s->'candidate_provided_metrics'
        )) order by ordinal)
        from jsonb_array_elements(k#>'{application_writing,strengths}') with ordinality as a(s, ordinal)
      ), '[]'::jsonb),
      'cover_letter', jsonb_build_object(
        'en', k#>'{application_writing,cover_letter,en}',
        'pt-BR', k#>'{application_writing,cover_letter,pt-BR}'
      ),
      'short_answer', jsonb_build_object(
        'en', k#>'{application_writing,short_answer,en}',
        'pt-BR', k#>'{application_writing,short_answer,pt-BR}'
      )
    )
  );
end $$;
revoke all on function private.read_candidate_knowledge() from public, anon;
grant execute on function private.read_candidate_knowledge() to authenticated;

create or replace function public.get_candidate_knowledge()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.read_candidate_knowledge()
$$;
revoke all on function public.get_candidate_knowledge() from public, anon;
grant execute on function public.get_candidate_knowledge() to authenticated;
comment on function public.get_candidate_knowledge() is
  'Owner-only safe live projection of Candidate Knowledge. No identity, declarations, pay history or Vault access.';

create or replace function private.read_candidate_knowledge()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare k jsonb; identity_data jsonb; modified timestamptz; identity_modified timestamptz;
begin
 if auth.uid() is null or not private.is_owner() then
  raise exception 'Workspace owner required' using errcode='42501';
 end if;
 select decrypted_secret::jsonb,updated_at into k,modified
 from vault.decrypted_secrets where name='career_radar_candidate_answers';
 if k is null then raise exception 'Candidate knowledge unavailable' using errcode='P0002'; end if;
 select decrypted_secret::jsonb,updated_at into identity_data,identity_modified
 from vault.decrypted_secrets where name='career_radar_candidate_identity';
 return jsonb_build_object('updated_at',modified,'knowledge',k,
   'identity',coalesce(identity_data,'{}'::jsonb),'identity_updated_at',identity_modified);
end $$;
revoke all on function private.read_candidate_knowledge() from public,anon;
grant execute on function private.read_candidate_knowledge() to authenticated;
comment on function public.get_candidate_knowledge() is
 'Complete candidate knowledge and identity for the confirmed workspace owner only. No arbitrary Vault access.';

-- One expiring claim per application or other independently coordinated resource.
create table private.recruiting_claims (
  resource text primary key check (btrim(resource) <> ''),
  run_id uuid not null,
  expires_at timestamptz not null
);
alter table private.recruiting_claims enable row level security;
revoke all on private.recruiting_claims from public, anon, authenticated;
grant usage on schema private to service_role;
grant select, insert, update, delete on private.recruiting_claims to service_role;

create function private.recruiting_claim(p_resource text, p_run_id uuid, p_action text default 'acquire')
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_resource is null or btrim(p_resource) = '' or p_run_id is null then
    raise exception 'Resource and run ID are required';
  end if;

  if p_action = 'acquire' then
    insert into private.recruiting_claims as claim (resource, run_id, expires_at)
    values (p_resource, p_run_id, clock_timestamp() + interval '15 minutes')
    on conflict (resource) do update
      set run_id = excluded.run_id,
          expires_at = clock_timestamp() + interval '15 minutes'
      where claim.expires_at <= clock_timestamp() or claim.run_id = p_run_id;
  elsif p_action = 'renew' then
    update private.recruiting_claims
    set expires_at = clock_timestamp() + interval '15 minutes'
    where resource = p_resource and run_id = p_run_id and expires_at > clock_timestamp();
  elsif p_action = 'release' then
    delete from private.recruiting_claims
    where resource = p_resource and run_id = p_run_id;
  else
    raise exception 'Action must be acquire, renew or release';
  end if;

  return found;
end;
$$;
revoke all on function private.recruiting_claim(text, uuid, text) from public, anon, authenticated;
grant execute on function private.recruiting_claim(text, uuid, text) to service_role;

-- Reject callers using the retired run-wide lease.
create function private.recruiting_lock(p_run_id uuid, p_action text default 'acquire')
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  raise exception 'Recruiting now uses per-application claims. Reload AGENTS.md from main.';
end;
$$;
revoke all on function private.recruiting_lock(uuid, text) from public, anon, authenticated;
grant execute on function private.recruiting_lock(uuid, text) to service_role;

-- No legacy score conversions or inferred email classifications.
alter table public.applications
 add column importance smallint check (importance between 0 and 5),
 add column portal text,
 add column contract_type text,
 add column requirements text,
 add column importance_reason text;

-- Unrated historical records can still be reconciled and archived.
create function private.validate_gather() returns trigger language plpgsql
set search_path = '' as $$
begin
 if new.importance is null or new.source_url !~ '^https?://[^[:space:]]+$'
    or nullif(btrim(new.portal),'') is null
    or nullif(btrim(new.requirements),'') is null
    or nullif(btrim(new.importance_reason),'') is null
    or nullif(btrim(new.eligibility),'') is null
    or nullif(btrim(new.remote),'') is null
    or nullif(btrim(new.salary),'') is null
    or nullif(btrim(new.contract_type),'') is null then
   raise exception 'Gather requires importance, rationale, posting URL, portal, requirements, eligibility, location, salary and contract';
 end if;
 return new;
end $$;
revoke all on function private.validate_gather() from public,anon,authenticated;
create trigger validate_gather before insert or update of importance on public.applications
 for each row execute function private.validate_gather();

alter table public.tasks add column positive_at timestamptz,
 add constraint positive_email_link check (positive_at is null or
 (gmail_thread_id is not null and application_id is not null));

create table public.portal_sessions(
 portal text primary key check (btrim(portal)<>''),
 url text not null check (url ~ '^https://[^[:space:]]+$'),
 state text not null check (state in ('active','offline','login','blocked')),
 checked_at timestamptz not null default now(),
 reason text not null default ''
);
alter table public.portal_sessions enable row level security;
revoke all on public.portal_sessions from public,anon,authenticated;
grant select on public.portal_sessions to authenticated;
create policy owner_read on public.portal_sessions for select to authenticated
 using ((select private.is_owner()));

-- Agent-facing preflight. Re-read before touching any form and before submission.
create view private.apply_queue with (security_invoker=true) as
 select a.id,a.importance,a.deadline,a.updated_at,a.portal,a.source_url
 from public.applications a
 where a.outcome='active' and a.stage='discovered' and not a.submission_verified
 and a.importance between 0 and 4 and a.responsible='Agent'
 and a.source_url ~ '^https?://[^[:space:]]+$'
 and nullif(btrim(a.portal),'') is not null
 and nullif(btrim(a.contract_type),'') is not null
 and nullif(btrim(a.requirements),'') is not null
 and nullif(btrim(a.importance_reason),'') is not null
 and nullif(btrim(a.eligibility),'') is not null
 and nullif(btrim(a.remote),'') is not null and nullif(btrim(a.salary),'') is not null
 and (a.deadline is null or a.deadline >= (now() at time zone 'America/Sao_Paulo')::date)
 and not (a.source_data ? 'submission_in_progress' or a.source_data ? 'duplicate_of')
 and not exists (select 1 from public.tasks t where t.application_id=a.id
   and t.status<>'completed' and t.responsible='Candidate' and t.notes not like '[dismissed]%');
revoke all on private.apply_queue from public,anon,authenticated;
grant select on private.apply_queue to service_role;
