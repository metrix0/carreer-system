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
create index tasks_application_id on public.tasks(application_id);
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

-- Live Knowledge and identity are restricted to the confirmed owner.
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

create or replace function public.get_candidate_knowledge()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.read_candidate_knowledge()
$$;
revoke all on function public.get_candidate_knowledge() from public, anon;
grant execute on function public.get_candidate_knowledge() to authenticated;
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
create view private.eligible_forms with (security_invoker=true) as
 select a.id,a.importance,a.deadline,a.updated_at,a.portal,a.source_url
 from public.applications a
 where a.outcome='active' and a.stage='discovered' and not a.submission_verified
 and ((a.importance between 0 and 4 and a.responsible='Agent')
      or (a.importance=5 and a.responsible in ('Candidate','Agent')))
 and a.source_key not like 'synthetic:%' and coalesce(a.source_data->>'synthetic','false')<>'true'
 and not (a.source_data ? 'review_ready_at')
 and a.source_url ~ '^https?://[^[:space:]]+$'
 and nullif(btrim(a.portal),'') is not null
 and nullif(btrim(a.contract_type),'') is not null
 and nullif(btrim(a.requirements),'') is not null
 and nullif(btrim(a.importance_reason),'') is not null
 and nullif(btrim(a.eligibility),'') is not null
 and nullif(btrim(a.remote),'') is not null and nullif(btrim(a.salary),'') is not null
 and (a.deadline is null or a.deadline >= (now() at time zone 'America/Sao_Paulo')::date)
 and not (a.source_data ? 'submission_in_progress' or a.source_data ? 'duplicate_of')
 and not exists (select 1 from public.tasks p where p.application_id=a.id and p.positive_at is not null)
 and not exists (select 1 from public.tasks t where t.application_id=a.id
   and t.status<>'completed' and t.responsible='Candidate' and t.notes not like '[dismissed]%');

-- The submission queue can never include five-star jobs.
create view private.apply_queue with (security_invoker=true) as
 select * from private.eligible_forms where importance between 0 and 4;

-- Five-star jobs allow form preparation and a live handoff only.
create view private.review_queue with (security_invoker=true) as
 select * from private.eligible_forms where importance=5;
revoke all on private.eligible_forms,private.review_queue from public,anon,authenticated;
grant select on private.eligible_forms,private.review_queue to service_role;
revoke all on private.apply_queue from public,anon,authenticated;
grant select on private.apply_queue to service_role;

-- Trash is computed when the board is read. It never deletes rows or changes outcomes.
-- Older tasks retain their actual creation, completion and inbound dates.
alter table public.tasks add column updated_at timestamptz;
create trigger touch_task before update on public.tasks
 for each row when (old.* is distinct from new.*)
 execute function private.touch_application();

create view public.dashboard_jobs with (security_invoker=true) as
with activity as (
 select application_id,
        max(greatest(created_at, updated_at, completed_at, positive_at)) as last_task_at,
        bool_or(positive_at is not null) as followed
 from public.tasks where application_id is not null group by application_id
), jobs as (
 select a.id, a.source_key, a.company, a.position, a.stage, a.outcome, a.salary,
        a.remote, a.eligibility, a.deadline, a.source_url, a.next_action, a.responsible,
        a.submitted_at, a.submission_verified, a.confirmation, a.notes, a.created_at,
        a.updated_at, a.importance, a.portal, a.contract_type, a.requirements,
        a.importance_reason, a.source_data->'submission_details' as submission_details,
        greatest(a.updated_at, a.created_at, a.submitted_at, t.last_task_at) as last_activity_at,
        a.submission_verified or coalesce(t.followed,false) as contacted
 from public.applications a left join activity t on a.id=t.application_id
)
select jobs.*, contacted and last_activity_at <= now()-interval '1440 hours' as in_trash
from jobs;
revoke all on public.dashboard_jobs from public,anon,authenticated;
grant select on public.dashboard_jobs to authenticated,service_role;

-- Only the verified owner may change one named field in one of the two existing documents.
-- An empty expected array means absent. [null] represents an explicitly stored null.
create function private.write_knowledge_field(
 p_identity boolean, p_key text, p_expected jsonb, p_replacement jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 secret_id uuid;
 doc jsonb;
 actual jsonb;
begin
 if auth.uid() is null or not private.is_owner() then
  raise exception 'Owner access required' using errcode='42501';
 end if;
 if p_identity is null or nullif(btrim(p_key),'') is null or
    jsonb_typeof(p_replacement) is distinct from 'array' or jsonb_array_length(p_replacement)<>1 then
  raise exception 'Invalid knowledge field' using errcode='22023';
 end if;
 select id into strict secret_id from vault.secrets
 where name=case when p_identity then 'career_radar_candidate_identity' else 'career_radar_candidate_answers' end;
 -- Vault owns the row. Lock via its setter, then compare the freshly decrypted field.
 perform vault.update_secret(secret_id);
 select decrypted_secret::jsonb into strict doc from vault.decrypted_secrets where id=secret_id;
 if jsonb_typeof(doc) is distinct from 'object' then
  raise exception 'Unexpected knowledge format' using errcode='22023';
 end if;
 actual:=case when doc ? p_key then jsonb_build_array(doc->p_key) else '[]'::jsonb end;
 if actual is distinct from p_expected then
  raise exception 'Field changed. Reload before saving.' using errcode='40001';
 end if;
 perform vault.update_secret(secret_id,jsonb_set(doc,array[p_key],p_replacement->0,true)::text);
 return private.read_candidate_knowledge();
end $$;
revoke all on function private.write_knowledge_field(boolean,text,jsonb,jsonb) from public,anon;
grant execute on function private.write_knowledge_field(boolean,text,jsonb,jsonb) to authenticated;

create function public.save_knowledge_field(
 p_identity boolean, p_key text, p_expected jsonb, p_replacement jsonb
) returns jsonb language sql security invoker set search_path='' as $$
 select private.write_knowledge_field(p_identity,p_key,p_expected,p_replacement)
$$;
revoke all on function public.save_knowledge_field(boolean,text,jsonb,jsonb) from public,anon;
grant execute on function public.save_knowledge_field(boolean,text,jsonb,jsonb) to authenticated;

-- Requires the existing owner gate and authenticated USAGE on private.
-- Only scalar text and explicit string lists may cross the Vault boundary.
create function private.cv_text(value jsonb)
returns text language sql immutable strict security invoker set search_path = '' as $$
  select case when jsonb_typeof(value) = 'string' then nullif(btrim(value #>> '{}'), '') end
$$;

create function private.cv_strings(value jsonb)
returns jsonb language sql immutable security invoker set search_path = '' as $$
  select case when jsonb_typeof(value) = 'array'
    then jsonb_path_query_array(value, 'strict $[*] ? (@.type() == "string")')
    else '[]'::jsonb end
$$;

revoke all on function private.cv_text(jsonb), private.cv_strings(jsonb) from public, anon, authenticated;

-- Preserve both owner RPCs. Reuse their approved projections behind a separate job-scoped gate.
create function private.project_cv_profile()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  k jsonb;
  modified timestamptz;
begin
  select decrypted_secret::jsonb, updated_at into k, modified
  from vault.decrypted_secrets where name = 'career_radar_candidate_answers';

  if jsonb_typeof(k) is distinct from 'object' then
    raise exception 'Candidate Knowledge unavailable' using errcode = 'P0002';
  end if;

  return jsonb_strip_nulls(jsonb_build_object(
    'version', 1,
    'updated_at', modified,
    'name', private.cv_text(k->'candidate'),
    'summary', private.cv_text(k#>'{background,en}'),
    'city', private.cv_text(k#>'{location,city}'),
    'country', private.cv_text(k#>'{location,country}'),
    'portfolio', private.cv_text(k#>'{contact,portfolio}'),
    'linkedin', private.cv_text(k#>'{contact,linkedin}'),
    'github', private.cv_text(k#>'{contact,github}'),
    'experience', coalesce((
      select jsonb_agg(jsonb_build_object(
        'role', private.cv_text(item->'role'),
        'employer', private.cv_text(item->'employer'),
        'period', private.cv_text(item->'period'),
        'responsibilities', private.cv_strings(item->'responsibilities')
      ) order by pos)
      from jsonb_array_elements(case when jsonb_typeof(k->'employment_history') = 'array'
        then k->'employment_history' else '[]'::jsonb end) with ordinality as jobs(item,pos)
      where jsonb_typeof(item) = 'object'
    ), '[]'::jsonb),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', private.cv_text(item->'name'),
        'description', private.cv_text(item->'description'),
        'stack', private.cv_strings(item->'stack')
      ) order by pos)
      from jsonb_array_elements(case when jsonb_typeof(k->'projects') = 'array'
        then k->'projects' else '[]'::jsonb end) with ordinality as projects(item,pos)
      where jsonb_typeof(item) = 'object'
    ), '[]'::jsonb),
    'education', coalesce((
      select jsonb_agg(jsonb_build_object(
        'course', private.cv_text(item->'course'),
        'institution', private.cv_text(item->'institution'),
        'period', private.cv_text(item->'period')
      ) order by pos)
      from jsonb_array_elements(case when jsonb_typeof(k->'education_history') = 'array'
        then k->'education_history' else '[]'::jsonb end) with ordinality as schools(item,pos)
      where jsonb_typeof(item) = 'object'
    ), '[]'::jsonb),
    'skills', private.cv_strings(k#>'{skills,programming_languages}')
      || private.cv_strings(k#>'{skills,frontend}')
      || private.cv_strings(k#>'{skills,backend}')
      || private.cv_strings(k#>'{skills,databases}')
      || private.cv_strings(k#>'{skills,tools_and_infrastructure}')
      || private.cv_strings(k#>'{skills,ai_and_llms}'),
    'english', private.cv_text(k#>'{languages,english}'),
    'spanish', private.cv_text(k#>'{languages,spanish}')
  ));
end $$;
revoke all on function private.project_cv_profile() from public,anon,authenticated,service_role;

create or replace function private.read_cv_profile()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or private.is_owner() is not true then
    raise exception 'Workspace owner required' using errcode = '42501';
  end if;
  return private.project_cv_profile();
end $$;

create function private.project_cv_editor()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  k jsonb;
  profile jsonb;
  doc text;
  headline text;
  intro text;
begin
  profile := private.project_cv_profile() - array['english','spanish','skills','summary'];
  select decrypted_secret::jsonb into strict k from vault.decrypted_secrets
    where name = 'career_radar_candidate_answers';

  -- Extract only the title line and delimited summary from the saved English CV.
  -- No raw source text, historic contacts or free-form language notes leave Vault.
  doc := k#>>'{source_documents,cv_en,text}';
  headline := btrim(split_part(replace(doc, E'\r', ''), E'\n', 2));
  intro := btrim(regexp_replace(substring(doc from 'SUMMARY(.+?)TECH STACK'), '[[:space:]]+', ' ', 'g'));

  return profile || jsonb_strip_nulls(jsonb_build_object(
    'headline', case when length(headline) between 1 and 160 and headline like '%|%'
      and headline not like '%@%' then headline end,
    'summary', case when length(intro) between 1 and 1200 and intro not like '%@%' then intro end,
    'phone', private.cv_text(k#>'{contact,phone}'),
    'email', private.cv_text(k#>'{contact,recruitment_email}'),
    'average', case when jsonb_typeof(k#>'{education,average_self_reported_out_of_10}') = 'number'
      then k#>>'{education,average_self_reported_out_of_10}' end,
    'groups', jsonb_build_object(
      'frontend', private.cv_strings(k#>'{skills,frontend}'),
      'backend', private.cv_strings(k#>'{skills,backend}'),
      'databases', private.cv_strings(k#>'{skills,databases}'),
      'programming', private.cv_strings(k#>'{skills,programming_languages}'),
      'tools', private.cv_strings(k#>'{skills,tools_and_infrastructure}') || private.cv_strings(k#>'{skills,integrations}'),
      'ai', private.cv_strings(k#>'{skills,ai_and_llms}')
    ),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', private.cv_text(item->'name'),
        'description', private.cv_text(item->'description'),
        'url', private.cv_text(item->'url'),
        'stack', private.cv_strings(item->'stack'),
        'responsibilities', private.cv_strings(item->'responsibilities')
      ) order by pos)
      from jsonb_array_elements(case when jsonb_typeof(k->'projects') = 'array'
        then k->'projects' else '[]'::jsonb end) with ordinality as projects(item,pos)
      where jsonb_typeof(item) = 'object'
    ), '[]'::jsonb)
  ));
end $$;
revoke all on function private.project_cv_editor() from public,anon,authenticated,service_role;

create or replace function private.read_cv_editor()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or private.is_owner() is not true then
    raise exception 'Workspace owner required' using errcode = '42501';
  end if;
  return private.project_cv_editor();
end $$;

-- Private grants bind one short-lived secret to one active claim, job and revision.
create table private.cv_grants(
 application_id uuid primary key references public.applications(id) on delete cascade,
 run_id uuid not null, ticket_hash bytea not null unique,
 job_revision timestamptz not null, profile_revision timestamptz not null, expires_at timestamptz not null
);
alter table private.cv_grants enable row level security;
revoke all on private.cv_grants from public,anon,authenticated;

create table public.application_cvs(
 id uuid primary key, application_id uuid not null references public.applications(id),
 created_at timestamptz not null default now(),
 job_revision timestamptz not null, profile_revision timestamptz not null,
 locale text not null, pdf_base64 text not null
);
create index application_cvs_job on public.application_cvs(application_id,created_at desc);
alter table public.application_cvs enable row level security;
revoke all on public.application_cvs from public,anon,authenticated;
grant select on public.application_cvs to authenticated;
create policy owner_cv_read on public.application_cvs for select to authenticated using ((select private.is_owner()));

create function private.issue_cv_ticket(p_job uuid,p_run uuid)
returns text language plpgsql security definer set search_path='' as $$
declare
 ticket text:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
begin
 insert into private.cv_grants(application_id,run_id,ticket_hash,job_revision,profile_revision,expires_at)
 select f.id,p_run,sha256(convert_to(ticket,'UTF8')),f.updated_at,s.updated_at,
        least(c.expires_at,clock_timestamp()+interval '5 minutes')
 from private.eligible_forms f
 join private.recruiting_claims c on c.resource='application:'||f.id::text
 cross join vault.secrets s
 where f.id=p_job and c.run_id=p_run and c.expires_at>clock_timestamp()
   and s.name='career_radar_candidate_answers'
 on conflict(application_id) do update set
   run_id=excluded.run_id,ticket_hash=excluded.ticket_hash,job_revision=excluded.job_revision,
   profile_revision=excluded.profile_revision,expires_at=excluded.expires_at;
 if not found then raise exception 'Eligible job and active claim required' using errcode='42501'; end if;
 return ticket;
end $$;
revoke all on function private.issue_cv_ticket(uuid,uuid) from public,anon,authenticated;
grant execute on function private.issue_cv_ticket(uuid,uuid) to service_role;

-- No schema access to private or Vault for the client. This helper has one narrow caller.
create schema cv_exchange;
revoke all on schema cv_exchange from public;
grant usage on schema cv_exchange to anon;
create function cv_exchange.exchange(p_job uuid,p_ticket text,p_version uuid,p_pdf text,p_locale text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 g private.cv_grants;
 payload jsonb;
begin
 if length(p_ticket) is distinct from 64 then
  raise exception 'Invalid or expired CV grant' using errcode='42501';
 end if;
 select * into g from private.cv_grants
 where application_id=p_job and ticket_hash=sha256(convert_to(p_ticket,'UTF8')) for update;
 if not found or g.expires_at<=clock_timestamp() or not exists (
   select from private.eligible_forms f join private.recruiting_claims c on c.resource='application:'||f.id::text
   where f.id=p_job and f.updated_at=g.job_revision and c.run_id=g.run_id and c.expires_at>clock_timestamp()
 ) or not exists (
   select from vault.secrets where name='career_radar_candidate_answers' and updated_at=g.profile_revision
 ) then
  raise exception 'Invalid or expired CV grant' using errcode='42501';
 end if;
 if p_pdf is null and p_version is null then
  select jsonb_build_object('job',jsonb_build_object(
   'id',a.id,'updated_at',a.updated_at,'company',a.company,'position',a.position,
   'requirements',a.requirements,'description',a.source_data->'description','importance',a.importance),
   'profile',private.project_cv_profile(),'editor',private.project_cv_editor())
  into strict payload from public.applications a where a.id=p_job and a.updated_at=g.job_revision;
  if (payload#>>'{profile,updated_at}')::timestamptz is distinct from g.profile_revision then
    raise exception 'Profile changed' using errcode='40001';
  end if;
  return payload;
 end if;
 if p_version is null or p_locale is null or p_locale not in ('en','pt-BR') or
    p_pdf is null or length(p_pdf)>8000000 or left(p_pdf,7)<>'JVBERi0' or
    position(convert_to('%%EOF','UTF8') in decode(p_pdf,'base64'))=0 then
  raise exception 'Invalid CV output' using errcode='22023';
 end if;
 insert into public.application_cvs(id,application_id,job_revision,profile_revision,locale,pdf_base64)
 values(p_version,p_job,g.job_revision,g.profile_revision,p_locale,p_pdf);
 delete from private.cv_grants where application_id=p_job;
 return jsonb_build_object('version_id',p_version);
end $$;
revoke all on function cv_exchange.exchange(uuid,text,uuid,text,text) from public,anon,authenticated;
grant execute on function cv_exchange.exchange(uuid,text,uuid,text,text) to anon;

create function public.exchange_apply_cv(p_job uuid,p_ticket text,p_version uuid,p_pdf text,p_locale text)
returns jsonb language sql security invoker set search_path='' as $$
 select cv_exchange.exchange(p_job,p_ticket,p_version,p_pdf,p_locale)
$$;
revoke all on function public.exchange_apply_cv(uuid,text,uuid,text,text) from public,authenticated;
grant execute on function public.exchange_apply_cv(uuid,text,uuid,text,text) to anon;

revoke all on function private.read_cv_profile() from public, anon;
grant execute on function private.read_cv_profile() to authenticated;

create function public.get_cv_profile()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.read_cv_profile()
$$;

revoke all on function public.get_cv_profile() from public, anon;
grant execute on function public.get_cv_profile() to authenticated;

-- Dedicated editor projection. Keep the automation API and its contact exclusions unchanged.


revoke all on function private.read_cv_editor() from public, anon;
grant execute on function private.read_cv_editor() to authenticated;

create function public.get_cv_editor()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.read_cv_editor()
$$;
revoke all on function public.get_cv_editor() from public, anon;
grant execute on function public.get_cv_editor() to authenticated;

-- UI-only overlay on the existing editor. No new stored profile and no change
-- to the RPCs used for automated applications or the customization service.
create function private.read_cv_editor_languages()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  base jsonb;
  pt text;
  en text;
  headline text;
  intro text;
  history text;
  schools text;
  item jsonb;
  reading text;
  heading text;
  parts text[];
  points jsonb;
  idx int;
  pos int;
  english jsonb;
begin
  if auth.uid() is null or private.is_owner() is not true then
    raise exception 'Workspace owner required' using errcode = '42501';
  end if;
  base := private.read_cv_editor();
  english := jsonb_build_object('education', base->'education', 'experience', base->'experience', 'projects', base->'projects');
  select replace(private.cv_text(k#>'{source_documents,cv_pt_br,text}'), E'\r',''),
         replace(private.cv_text(k#>'{source_documents,cv_en,text}'), E'\r','')
  into strict pt, en from (
    select decrypted_secret::jsonb k from vault.decrypted_secrets where name='career_radar_candidate_answers'
  ) source;

  headline := btrim(split_part(pt, E'\n', 2));
  intro := btrim(regexp_replace(substring(pt from 'RESUMO(.+?)TECH STACK'), '[[:space:]]+', ' ', 'g'));

  -- The structured records are in Portuguese. Only overlay recognized English
  -- fields from the saved CV. Never return either document or its contact block.
  history := substring(en from 'EXPERIENCE AND PROJECTS[[:space:]]+(.+?)[[:space:]]+More projects in ');
  if history is not null and length(history) <= 16000 then
    foreach reading in array regexp_split_to_array(history, E'\\n(?=[0-9]{4}(?: until now|[–-][0-9]{4}) [–—]|[^•\\n]{1,48} [–—] [^\\n]+(?:\\n•|$))') loop
      heading := btrim(split_part(reading, E'\n', 1));
      if reading like '%@%' or length(heading) > 180 then continue; end if;
      parts := regexp_split_to_array(heading, ' [–—] *');
      if cardinality(parts) < 2 then continue; end if;
      select coalesce(jsonb_agg(line order by ord),'[]'::jsonb) into points
      from (
        select btrim(regexp_replace(v,'[[:space:]]+',' ','g')) line, ord
        from regexp_split_to_table(substr(reading,length(heading)+2),'•') with ordinality as lines(v,ord)
      ) cleaned where length(line) between 1 and 600;

      if parts[1] ~ '^[0-9]{4}( until now|[–-][0-9]{4})$' then
        select min(n)-1 into idx from jsonb_array_elements(base->'experience') with ordinality j(v,n)
          where regexp_replace(v->>'period','[^0-9]','','g') = regexp_replace(parts[1],'[^0-9]','','g')
          having count(*)=1;
        if idx is null then continue; end if;
        item := base->'experience'->idx;
        english := jsonb_set(english,array['experience',idx::text],item || jsonb_build_object(
          'role',parts[2], 'period',parts[1], 'employer',coalesce(parts[3],''),
          'responsibilities',case when jsonb_array_length(points)>0 then points else item->'responsibilities' end));
      else
        select min(n)-1 into idx from jsonb_array_elements(base->'projects') with ordinality j(v,n)
          where starts_with(lower(parts[1]),lower(v->>'name')) and length(v->>'name')>0 having count(*)=1;
        if idx is null then continue; end if;
        item := base->'projects'->idx;
        english := jsonb_set(english,array['projects',idx::text],item || jsonb_build_object(
          'description',parts[2],
          'responsibilities',case when jsonb_array_length(points)>0 then points else item->'responsibilities' end));
      end if;
    end loop;
  end if;

  -- Match the right-hand education column by the degree's date range.
  select string_agg(btrim(substring(l from ' {6,}([^ ].*)$')), ' ' order by ord)
    into schools from regexp_split_to_table(substring(en from 'TECH STACK +EDUCATION(.+?)EXPERIENCE AND PROJECTS'), E'\n')
      with ordinality as lines(l,ord);
  for item, pos in select v,n-1 from jsonb_array_elements(base->'education') with ordinality e(v,n) loop
    heading := replace(item->>'period','–','-');
    if heading ~ '^[0-9]{4}-[0-9]{4}$' and strpos(schools,heading || ' – ') > 0 then
      reading := split_part(split_part(schools,heading || ' – ',2),',',1);
      if length(reading) between 2 and 100 and reading !~ '[@0-9]' then
        english := jsonb_set(english,array['education',pos::text,'course'],to_jsonb(reading));
      end if;
    end if;
  end loop;

  return base || jsonb_build_object(
    'en', english,
    'pt', jsonb_strip_nulls(jsonb_build_object(
      'headline',case when length(headline) between 1 and 160 and headline like '%|%' and headline not like '%@%' then headline end,
      'summary',case when length(intro) between 1 and 1200 and intro not like '%@%' then intro end
    )));
end $$;

revoke all on function private.read_cv_editor_languages() from public, anon;
grant execute on function private.read_cv_editor_languages() to authenticated;
create function public.get_cv_editor_languages()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.read_cv_editor_languages()
$$;
revoke all on function public.get_cv_editor_languages() from public, anon;
grant execute on function public.get_cv_editor_languages() to authenticated;
-- Saved CV-only text lives in the encrypted canonical Knowledge document.
-- Reuse the same authorization and compare-and-swap mechanism as Knowledge edits.
create function private.read_cv_knowledge()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare profile jsonb; k jsonb;
begin
  if auth.uid() is null or private.is_owner() is not true then
    raise exception 'Workspace owner required' using errcode='42501';
  end if;
  profile := private.read_cv_editor_languages();
  select decrypted_secret::jsonb into strict k from vault.decrypted_secrets
    where name='career_radar_candidate_answers';
  return profile || jsonb_build_object('cv_override_expected',
    case when k ? 'cv_overrides' then jsonb_build_array(k->'cv_overrides') else '[]'::jsonb end);
end $$;
revoke all on function private.read_cv_knowledge() from public,anon;
grant execute on function private.read_cv_knowledge() to authenticated;

create function public.get_cv_knowledge()
returns jsonb language sql stable security invoker set search_path='' as $$
  select private.read_cv_knowledge()
$$;
revoke all on function public.get_cv_knowledge() from public,anon;
grant execute on function public.get_cv_knowledge() to authenticated;

create function public.save_cv_knowledge(p_expected jsonb,p_overrides jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  if jsonb_typeof(p_overrides) is distinct from 'object' or octet_length(p_overrides::text)>250000 then
    raise exception 'Invalid CV overrides' using errcode='22023';
  end if;
  perform private.write_knowledge_field(false,'cv_overrides',p_expected,jsonb_build_array(p_overrides));
  return private.read_cv_knowledge();
end $$;
revoke all on function public.save_cv_knowledge(jsonb,jsonb) from public,anon;
grant execute on function public.save_cv_knowledge(jsonb,jsonb) to authenticated;

-- One canonical Knowledge record per fact. CV is a projection and editor of those records.
do $$
declare k jsonb; sid uuid;
begin
 select id into strict sid from vault.secrets where name='career_radar_candidate_answers';
 perform vault.update_secret(sid);
 select decrypted_secret::jsonb into strict k from vault.decrypted_secrets where id=sid;
 -- This migration was prepared against a record with no saved CV overrides.
 -- Refuse to discard any edits made after inspection.
 if k ? 'cv_overrides' and k->'cv_overrides' <> '{}'::jsonb then
  raise exception 'Modernize saved CV edits before removing overrides';
 end if;
 k:=k-'cv_overrides';
 if not k ? 'headline' then
  k:=jsonb_set(k,'{headline}',jsonb_build_object(
    'en',btrim(split_part(replace(k#>>'{source_documents,cv_en,text}',E'\r',''),E'\n',2)),
    'pt_br',btrim(split_part(replace(k#>>'{source_documents,cv_pt_br,text}',E'\r',''),E'\n',2))));
 end if;
 -- The existing production record received a separate, private localization
 -- backfill during this migration. Never commit candidate-specific text here.
 -- Other installations can enter localized wording in the ordinary Knowledge editor.
 perform vault.update_secret(sid,k::text);
end $$;

create function private.read_cv_canonical()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare k jsonb; stamp timestamptz; fields jsonb;
begin
 if auth.uid() is null or private.is_owner() is not true then
   raise exception 'Workspace owner required' using errcode='42501';
 end if;
 select decrypted_secret::jsonb,updated_at into strict k,stamp
 from vault.decrypted_secrets where name='career_radar_candidate_answers';
 select jsonb_object_agg(key,value) into fields from jsonb_each(k)
 where key in ('candidate','contact','location','headline','background','education','education_history','employment_history','projects','skills','languages');
 return jsonb_build_object('knowledge',fields,'revision',md5(k::text),'updated_at',stamp);
end $$;
revoke all on function private.read_cv_canonical() from public,anon;
grant execute on function private.read_cv_canonical() to authenticated;
create function public.get_cv_canonical()
returns jsonb language sql stable security invoker set search_path='' as $$
 select private.read_cv_canonical()
$$;
revoke all on function public.get_cv_canonical() from public,anon;
grant execute on function public.get_cv_canonical() to authenticated;

create function private.write_cv_canonical(p_expected text,p_changes jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare k jsonb; sid uuid; field text; item jsonb;
begin
 if auth.uid() is null or private.is_owner() is not true then
   raise exception 'Workspace owner required' using errcode='42501';
 end if;
 if jsonb_typeof(p_changes) is distinct from 'object' or octet_length(p_changes::text)>250000 then
   raise exception 'Invalid Knowledge changes' using errcode='22023';
 end if;
 for field,item in select key,value from jsonb_each(p_changes) loop
   if field not in ('candidate','contact','headline','background','education','education_history','employment_history','projects','skills','languages')
     or jsonb_typeof(item) is distinct from (case when field='candidate' then 'string'
       when field in ('education_history','employment_history','projects') then 'array' else 'object' end) then
     raise exception 'Invalid Knowledge field' using errcode='22023';
   end if;
 end loop;
 select id into strict sid from vault.secrets where name='career_radar_candidate_answers';
 perform vault.update_secret(sid);
 select decrypted_secret::jsonb into strict k from vault.decrypted_secrets where id=sid;
 if md5(k::text) is distinct from p_expected then
   raise exception 'Knowledge changed; reload' using errcode='40001';
 end if;
 perform vault.update_secret(sid,(k||p_changes)::text);
 return private.read_cv_canonical();
end $$;
revoke all on function private.write_cv_canonical(text,jsonb) from public,anon;
grant execute on function private.write_cv_canonical(text,jsonb) to authenticated;
create function public.save_cv_canonical(p_expected text,p_changes jsonb)
returns jsonb language sql security invoker set search_path='' as $$
 select private.write_cv_canonical(p_expected,p_changes)
$$;
revoke all on function public.save_cv_canonical(text,jsonb) from public,anon;
grant execute on function public.save_cv_canonical(text,jsonb) to authenticated;

-- Old open browser tabs must reload instead of writing a second source of truth.
create or replace function public.save_cv_knowledge(p_expected jsonb,p_overrides jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 raise exception 'CV moved to canonical Knowledge; reload' using errcode='40001';
end $$;

create or replace function private.project_cv_profile()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  k jsonb;
  modified timestamptz;
begin
  select decrypted_secret::jsonb, updated_at into k, modified
  from vault.decrypted_secrets where name = 'career_radar_candidate_answers';

  if jsonb_typeof(k) is distinct from 'object' then
    raise exception 'Candidate Knowledge unavailable' using errcode = 'P0002';
  end if;

  return jsonb_strip_nulls(jsonb_build_object(
    'version', 1,
    'updated_at', modified,
    'name', private.cv_text(k->'candidate'),
    'summary', private.cv_text(k#>'{background,en}'),
    'city', private.cv_text(k#>'{location,city}'),
    'country', private.cv_text(k#>'{location,country}'),
    'portfolio', private.cv_text(k#>'{contact,portfolio}'),
    'linkedin', private.cv_text(k#>'{contact,linkedin}'),
    'github', private.cv_text(k#>'{contact,github}'),
    'experience', coalesce((
      select jsonb_agg(jsonb_build_object(
        'role', private.cv_text(coalesce(item->'role_en',item->'role')),
        'employer', private.cv_text(item->'employer'),
        'period', private.cv_text(item->'period'),
        'responsibilities', private.cv_strings(coalesce(item->'responsibilities_en',item->'responsibilities'))
      ) order by pos)
      from jsonb_array_elements(case when jsonb_typeof(k->'employment_history') = 'array'
        then k->'employment_history' else '[]'::jsonb end) with ordinality as jobs(item,pos)
      where jsonb_typeof(item) = 'object'
    ), '[]'::jsonb),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', private.cv_text(item->'name'),
        'description', private.cv_text(coalesce(item->'description_en',item->'description')),
        'stack', private.cv_strings(item->'stack')
      ) order by pos)
      from jsonb_array_elements(case when jsonb_typeof(k->'projects') = 'array'
        then k->'projects' else '[]'::jsonb end) with ordinality as projects(item,pos)
      where jsonb_typeof(item) = 'object'
    ), '[]'::jsonb),
    'education', coalesce((
      select jsonb_agg(jsonb_build_object(
        'course', private.cv_text(coalesce(item->'course_en',item->'course')),
        'institution', private.cv_text(item->'institution'),
        'period', private.cv_text(item->'period')
      ) order by pos)
      from jsonb_array_elements(case when jsonb_typeof(k->'education_history') = 'array'
        then k->'education_history' else '[]'::jsonb end) with ordinality as schools(item,pos)
      where jsonb_typeof(item) = 'object'
    ), '[]'::jsonb),
    'skills', private.cv_strings(k#>'{skills,programming_languages}')
      || private.cv_strings(k#>'{skills,frontend}')
      || private.cv_strings(k#>'{skills,backend}')
      || private.cv_strings(k#>'{skills,databases}')
      || private.cv_strings(k#>'{skills,tools_and_infrastructure}')
      || private.cv_strings(k#>'{skills,ai_and_llms}'),
    'english', private.cv_text(k#>'{languages,english}'),
    'spanish', private.cv_text(k#>'{languages,spanish}')
  ));
end $$;
revoke all on function private.project_cv_profile() from public,anon,authenticated,service_role;


create or replace function private.project_cv_editor()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  k jsonb;
  profile jsonb;
begin
  profile := private.project_cv_profile() - array['english','spanish','skills','summary'];
  select decrypted_secret::jsonb into strict k from vault.decrypted_secrets
    where name = 'career_radar_candidate_answers';

  return profile || jsonb_strip_nulls(jsonb_build_object(
    'headline', private.cv_text(k#>'{headline,en}'),
    'english', private.cv_text(k#>'{languages,english}'),
    'summary', private.cv_text(k#>'{background,en}'),
    'phone', private.cv_text(k#>'{contact,phone}'),
    'email', private.cv_text(k#>'{contact,recruitment_email}'),
    'average', case when jsonb_typeof(k#>'{education,average_self_reported_out_of_10}') = 'number'
      then k#>>'{education,average_self_reported_out_of_10}' end,
    'groups', jsonb_build_object(
      'frontend', private.cv_strings(k#>'{skills,frontend}'),
      'backend', private.cv_strings(k#>'{skills,backend}'),
      'databases', private.cv_strings(k#>'{skills,databases}'),
      'programming', private.cv_strings(k#>'{skills,programming_languages}'),
      'tools', private.cv_strings(k#>'{skills,tools_and_infrastructure}') || private.cv_strings(k#>'{skills,integrations}'),
      'ai', private.cv_strings(k#>'{skills,ai_and_llms}')
    ),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', private.cv_text(item->'name'),
        'description', private.cv_text(coalesce(item->'description_en',item->'description')),
        'url', private.cv_text(item->'url'),
        'stack', private.cv_strings(item->'stack'),
        'responsibilities', private.cv_strings(coalesce(item->'responsibilities_en',item->'responsibilities'))
      ) order by pos)
      from jsonb_array_elements(case when jsonb_typeof(k->'projects') = 'array'
        then k->'projects' else '[]'::jsonb end) with ordinality as projects(item,pos)
      where jsonb_typeof(item) = 'object'
    ), '[]'::jsonb)
  ));
end $$;
revoke all on function private.project_cv_editor() from public,anon,authenticated,service_role;


-- Legacy read also uses Knowledge; no historical CV text overlays.
create or replace function private.read_cv_editor_languages()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare k jsonb;
begin
 if auth.uid() is null or private.is_owner() is not true then
  raise exception 'Workspace owner required' using errcode='42501';
 end if;
 select decrypted_secret::jsonb into strict k from vault.decrypted_secrets where name='career_radar_candidate_answers';
 return private.project_cv_editor() || jsonb_build_object('pt',jsonb_build_object(
   'headline',k#>'{headline,pt_br}','summary',k#>'{background,pt_br}'));
end $$;


create or replace function private.project_cv_editor()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  k jsonb;
  profile jsonb;
begin
  profile := private.project_cv_profile() - array['spanish','skills'];
  select decrypted_secret::jsonb into strict k from vault.decrypted_secrets
    where name = 'career_radar_candidate_answers';

  -- Render only current canonical Knowledge; archived CV snapshots are provenance.
  return profile || jsonb_strip_nulls(jsonb_build_object(
    'headline', private.cv_text(k#>'{background,headline}'),
    'phone', private.cv_text(k#>'{contact,phone}'),
    'email', private.cv_text(k#>'{contact,recruitment_email}'),
    'average', case when jsonb_typeof(k#>'{education,average_self_reported_out_of_10}') = 'number'
      then k#>>'{education,average_self_reported_out_of_10}' end,
    'groups', jsonb_build_object(
      'frontend', private.cv_strings(k#>'{skills,frontend}'),
      'backend', private.cv_strings(k#>'{skills,backend}'),
      'databases', private.cv_strings(k#>'{skills,databases}'),
      'programming', private.cv_strings(k#>'{skills,programming_languages}'),
      'tools', private.cv_strings(k#>'{skills,tools_and_infrastructure}') || private.cv_strings(k#>'{skills,integrations}'),
      'ai', private.cv_strings(k#>'{skills,ai_and_llms}')
    ),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', private.cv_text(item->'name'),
        'description', private.cv_text(item->'description'),
        'url', private.cv_text(item->'url'),
        'stack', private.cv_strings(item->'stack'),
        'responsibilities', private.cv_strings(item->'responsibilities') || CASE WHEN jsonb_typeof(item#>'{metrics,current_candidate_confirmed}')='string' THEN jsonb_build_array(item#>'{metrics,current_candidate_confirmed}') ELSE '[]'::jsonb END
      ) order by pos)
      from jsonb_array_elements(case when jsonb_typeof(k->'projects') = 'array'
        then k->'projects' else '[]'::jsonb end) with ordinality as projects(item,pos)
      where jsonb_typeof(item) = 'object'
    ), '[]'::jsonb)
  ));
end $$;

-- Canonical CV source: return only relevant Knowledge sections, not identity,
-- financial details, job preferences, raw historical documents or application answers.
create function private.cv_source_payload(k jsonb, modified timestamptz)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'updated_at', modified,
    'revision', encode(sha256(convert_to(k::text,'UTF8')),'hex'),
    'source', coalesce((
      select jsonb_object_agg(key,value) from jsonb_each(k)
      where key in ('candidate','contact','location','background','education','education_history',
                    'employment_history','projects','skills','languages','cv_usage')
    ),'{}'::jsonb)
  )
$$;
revoke all on function private.cv_source_payload(jsonb,timestamptz) from public,anon,authenticated,service_role;

create function private.read_cv_source()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare k jsonb; modified timestamptz;
begin
  if auth.uid() is null or private.is_owner() is not true then
    raise exception 'Workspace owner required' using errcode='42501';
  end if;
  select decrypted_secret::jsonb,updated_at into strict k,modified
    from vault.decrypted_secrets where name='career_radar_candidate_answers';
  return private.cv_source_payload(k,modified);
end $$;
revoke all on function private.read_cv_source() from public,anon,authenticated,service_role;
grant execute on function private.read_cv_source() to authenticated;
create function public.get_cv_source()
returns jsonb language sql stable security invoker set search_path='' as $$
  select private.read_cv_source()
$$;
revoke all on function public.get_cv_source() from public,anon;
grant execute on function public.get_cv_source() to authenticated;

create function private.write_cv_source(p_expected text,p_changes jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare k jsonb; sid uuid; revision text; change record;
begin
  if auth.uid() is null or private.is_owner() is not true then
    raise exception 'Workspace owner required' using errcode='42501';
  end if;
  if p_expected is null or p_expected !~ '^[0-9a-f]{64}$' or
      jsonb_typeof(p_changes) is distinct from 'object' or octet_length(p_changes::text)>1000000 then
    raise exception 'Invalid CV source update' using errcode='22023';
  end if;
  for change in select key,value from jsonb_each(p_changes) loop
    if change.key not in ('candidate','contact','background','education','education_history',
                         'employment_history','projects','skills','languages','cv_usage') or
      jsonb_typeof(change.value) is distinct from (case
        when change.key='candidate' then 'string'
        when change.key in ('education_history','employment_history','projects') then 'array'
        else 'object' end) then
      raise exception 'Invalid CV source field' using errcode='22023';
    end if;
  end loop;
  select id into strict sid from vault.secrets where name='career_radar_candidate_answers';
  perform vault.update_secret(sid);
  select decrypted_secret::jsonb into strict k from vault.decrypted_secrets where id=sid;
  revision:=encode(sha256(convert_to(k::text,'UTF8')),'hex');
  if revision is distinct from p_expected then
    raise exception 'Knowledge changed. Reload before saving.' using errcode='40001';
  end if;
  if k ? 'cv_overrides' and k->'cv_overrides'<>'{}'::jsonb then
    raise exception 'Legacy CV text needs reconciliation' using errcode='40001';
  end if;
  if p_changes<>'{}'::jsonb then
    perform vault.update_secret(sid,((k || p_changes)-'cv_overrides')::text);
  end if;
  return private.read_cv_source();
end $$;
revoke all on function private.write_cv_source(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function private.write_cv_source(text,jsonb) to authenticated;
create function public.save_cv_source(p_expected text,p_changes jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select private.write_cv_source(p_expected,p_changes)
$$;
revoke all on function public.save_cv_source(text,jsonb) from public,anon;
grant execute on function public.save_cv_source(text,jsonb) to authenticated;

-- Old clients cannot create another competing CV profile.
create or replace function public.save_cv_knowledge(p_expected jsonb,p_overrides jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  raise exception 'Reload the CV editor to save directly to Knowledge' using errcode='40001';
end $$;

create or replace function private.read_cv_editor_languages()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or private.is_owner() is not true then
    raise exception 'Workspace owner required' using errcode='42501';
  end if;
  return private.project_cv_editor();
end $$;

create or replace function private.read_cv_knowledge()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or private.is_owner() is not true then
    raise exception 'Workspace owner required' using errcode='42501';
  end if;
  return private.project_cv_editor() || jsonb_build_object('cv_override_expected','[]'::jsonb);
end $$;


-- Retire the superseded intermediate writer. Reloading opens the canonical reference-based editor.
create or replace function private.write_cv_canonical(p_expected text,p_changes jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or private.is_owner() is not true then
   raise exception 'Workspace owner required' using errcode='42501';
 end if;
 raise exception 'Reload the CV editor to save directly to Knowledge' using errcode='40001';
end $$;
create or replace function public.save_cv_canonical(p_expected text,p_changes jsonb)
returns jsonb language sql security invoker set search_path='' as $$
 select private.write_cv_canonical(p_expected,p_changes)
$$;

-- Remove only the redundant legacy headline once both language values are preserved.
do $$
declare sid uuid; k jsonb;
begin
 select id into strict sid from vault.secrets where name='career_radar_candidate_answers';
 perform vault.update_secret(sid);
 select decrypted_secret::jsonb into strict k from vault.decrypted_secrets where id=sid;
 if k ? 'headline' and k#>'{headline,en}'=k#>'{background,headline}'
   and k#>'{headline,pt_br}' is not distinct from k#>'{cv_usage,translations,pt,background.headline,value}' then
  perform vault.update_secret(sid,(k-'headline')::text);
 end if;
end $$;

-- Use the English editor's saved presentation for application CV generation.
-- Canonical Knowledge keeps every fact and project available for matching.
create function private.cv_visible_rows(k jsonb, section text)
returns table (item jsonb, pos bigint) language sql immutable security invoker set search_path='' as $$
  with settings as (select k#>array['cv_usage','en','row_order',section] as ordering)
  select candidate.item, coalesce(selected.pos, candidate.pos)
  from settings
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(k->section)='array' then k->section else '[]'::jsonb end
  ) with ordinality as candidate(item,pos)
  left join lateral (
    select saved.pos
    from jsonb_array_elements_text(
      case when jsonb_typeof(settings.ordering)='array' then settings.ordering else '[]'::jsonb end
    ) with ordinality as saved(ref,pos)
    where saved.ref=coalesce(private.cv_text(candidate.item->'cv_id'),section||':'||(candidate.pos-1))
    order by saved.pos limit 1
  ) selected on true
  where jsonb_typeof(candidate.item)='object'
    and (jsonb_typeof(settings.ordering) is distinct from 'array' or selected.pos is not null)
$$;

create function private.cv_visible_skill_groups(k jsonb)
returns jsonb language sql immutable security invoker set search_path='' as $$
  with settings as (select k#>'{cv_usage,en,skill_groups}' as saved)
  select case when jsonb_typeof(settings.saved)='array' then coalesce((
    select jsonb_agg(jsonb_build_object('label',coalesce(private.cv_text(chosen_group.value->'label'),''),
      'items', coalesce((
        select jsonb_agg(private.cv_text(ref.value->'value') order by ref.pos)
        from jsonb_array_elements(
          case when jsonb_typeof(chosen_group.value->'refs')='array' then chosen_group.value->'refs' else '[]'::jsonb end
        ) with ordinality ref(value,pos)
        where ref.value->>'key' in ('frontend','backend','databases','programming_languages',
          'tools_and_infrastructure','integrations','ai_and_llms','additional_recorded_experience')
          and private.cv_text(ref.value->'value') is not null
          and (k#>array['skills',ref.value->>'key']) @> jsonb_build_array(private.cv_text(ref.value->'value'))
      ),'[]'::jsonb)) order by chosen_group.pos)
    from jsonb_array_elements(settings.saved) with ordinality chosen_group(value,pos)
  ),'[]'::jsonb) else jsonb_build_array(
    jsonb_build_object('label','Frontend','items',private.cv_strings(k#>'{skills,frontend}')),
    jsonb_build_object('label','Backend','items',private.cv_strings(k#>'{skills,backend}')),
    jsonb_build_object('label','Databases','items',private.cv_strings(k#>'{skills,databases}')),
    jsonb_build_object('label','Programming','items',private.cv_strings(k#>'{skills,programming_languages}')),
    jsonb_build_object('label','DevOps & tools','items',
      private.cv_strings(k#>'{skills,tools_and_infrastructure}')||private.cv_strings(k#>'{skills,integrations}')),
    jsonb_build_object('label','AI & LLMs','items',private.cv_strings(k#>'{skills,ai_and_llms}'))
  ) end from settings
$$;
revoke all on function private.cv_visible_rows(jsonb,text), private.cv_visible_skill_groups(jsonb)
  from public,anon,authenticated,service_role;

create or replace function private.project_cv_profile()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  k jsonb;
  modified timestamptz;
begin
  select decrypted_secret::jsonb, updated_at into k, modified
  from vault.decrypted_secrets where name = 'career_radar_candidate_answers';

  if jsonb_typeof(k) is distinct from 'object' then
    raise exception 'Candidate Knowledge unavailable' using errcode = 'P0002';
  end if;

  return jsonb_strip_nulls(jsonb_build_object(
    'version', 1,
    'updated_at', modified,
    'name', private.cv_text(k->'candidate'),
    'summary', private.cv_text(k#>'{background,en}'),
    'city', private.cv_text(k#>'{location,city}'),
    'country', private.cv_text(k#>'{location,country}'),
    'portfolio', private.cv_text(k#>'{contact,portfolio}'),
    'linkedin', private.cv_text(k#>'{contact,linkedin}'),
    'github', private.cv_text(k#>'{contact,github}'),
    'experience', coalesce((
      select jsonb_agg(jsonb_build_object(
        'role', private.cv_text(coalesce(item->'role_en',item->'role')),
        'employer', private.cv_text(item->'employer'),
        'period', private.cv_text(item->'period'),
        'responsibilities', private.cv_strings(coalesce(item->'responsibilities_en',item->'responsibilities'))
      ) order by pos)
      from private.cv_visible_rows(k,'employment_history') as jobs
    ), '[]'::jsonb),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', private.cv_text(item->'name'),
        'description', private.cv_text(coalesce(item->'description_en',item->'description')),
        'stack', private.cv_strings(item->'stack')
      ) order by pos)
      from private.cv_visible_rows(k,'projects') as projects
    ), '[]'::jsonb),
    'education', coalesce((
      select jsonb_agg(jsonb_build_object(
        'course', private.cv_text(coalesce(item->'course_en',item->'course')),
        'institution', private.cv_text(item->'institution'),
        'period', private.cv_text(item->'period')
      ) order by pos)
      from private.cv_visible_rows(k,'education_history') as schools
    ), '[]'::jsonb),
    'skills', coalesce((
      select jsonb_agg(skill.value order by section.pos,skill.pos)
      from jsonb_array_elements(private.cv_visible_skill_groups(k)) with ordinality section(value,pos)
      cross join lateral jsonb_array_elements(section.value->'items') with ordinality skill(value,pos)
    ),'[]'::jsonb),
    'english', case
      when coalesce(k#>'{cv_usage,en,hidden}','[]'::jsonb) ? 'languages.english' then null
      when private.cv_text(k#>'{languages,english}') ~* '^fluent english' then 'Fluent'
      else private.cv_text(k#>'{languages,english}') end,
    'spanish', private.cv_text(k#>'{languages,spanish}')
  ));
end $$;
create or replace function private.project_cv_editor()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  k jsonb;
  profile jsonb;
begin
  profile := private.project_cv_profile() - array['spanish','skills'];
  select decrypted_secret::jsonb into strict k from vault.decrypted_secrets
    where name = 'career_radar_candidate_answers';

  -- Render only current canonical Knowledge; archived CV snapshots are provenance.
  return profile || jsonb_strip_nulls(jsonb_build_object(
    'headline', private.cv_text(k#>'{background,headline}'),
    'phone', private.cv_text(k#>'{contact,phone}'),
    'email', private.cv_text(k#>'{contact,recruitment_email}'),
    'average', case when jsonb_typeof(k#>'{education,average_self_reported_out_of_10}') = 'number'
      and not (coalesce(k#>'{cv_usage,en,hidden}','[]'::jsonb) ? 'education.average_self_reported_out_of_10')
      then k#>>'{education,average_self_reported_out_of_10}' end,
    'skill_groups', private.cv_visible_skill_groups(k),
    'groups', jsonb_build_object(
      'frontend', private.cv_strings(k#>'{skills,frontend}'),
      'backend', private.cv_strings(k#>'{skills,backend}'),
      'databases', private.cv_strings(k#>'{skills,databases}'),
      'programming', private.cv_strings(k#>'{skills,programming_languages}'),
      'tools', private.cv_strings(k#>'{skills,tools_and_infrastructure}') || private.cv_strings(k#>'{skills,integrations}'),
      'ai', private.cv_strings(k#>'{skills,ai_and_llms}')
    ),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', private.cv_text(item->'name'),
        'description', private.cv_text(coalesce(item->'description_en',item->'description')),
        'url', private.cv_text(item->'url'),
        'stack', private.cv_strings(item->'stack'),
        'responsibilities', private.cv_strings(item->'responsibilities') || CASE WHEN jsonb_typeof(item#>'{metrics,current_candidate_confirmed}')='string' THEN jsonb_build_array(item#>'{metrics,current_candidate_confirmed}') ELSE '[]'::jsonb END
      ) order by pos)
      from private.cv_visible_rows(k,'projects') as projects
    ), '[]'::jsonb)
  ));
end $$;


-- Knowledge owns the contents and order. Numeric caps are the only array selection.
CREATE OR REPLACE FUNCTION private.cv_publication_limit(v jsonb)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path='' AS $$
  select case when jsonb_typeof(v)='number' and v#>>'{}' ~ '^[0-9]{1,4}$'
    then least((v#>>'{}')::integer,1000) else 0 end
$$;
REVOKE ALL ON FUNCTION private.cv_publication_limit(jsonb) FROM public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.cv_visible_rows(k jsonb, section text)
RETURNS TABLE(item jsonb,pos bigint) LANGUAGE sql IMMUTABLE SET search_path='' AS $$
  select candidate.item,candidate.pos
  from jsonb_array_elements(case when jsonb_typeof(k->section)='array' then k->section else '[]'::jsonb end)
    with ordinality as candidate(item,pos)
  where jsonb_typeof(candidate.item)='object'
    and candidate.pos <= private.cv_publication_limit(k#>array['cv_usage','limits','cv',section])
  order by candidate.pos
$$;

CREATE OR REPLACE FUNCTION private.cv_visible_skill_groups(k jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path='' AS $$
  with categories(key,label,pos) as (values
    ('frontend','Frontend',1),('backend','Backend & APIs',2),('databases','Data',3),
    ('ai_and_llms','AI & LLMs',4),('programming_languages','Programming languages',5),
    ('tools_and_infrastructure','Tools & infrastructure',6),('integrations','Integrations',7),
    ('additional_recorded_experience','Additional skills',8)
  ), selected as (
    select c.label,c.pos,coalesce((
      select jsonb_agg(s.item order by s.pos)
      from jsonb_array_elements(case when jsonb_typeof(k#>array['skills',c.key])='array' then k#>array['skills',c.key] else '[]'::jsonb end)
        with ordinality s(item,pos)
      where s.pos <= private.cv_publication_limit(k#>array['cv_usage','limits','cv','skills',c.key])
        and jsonb_typeof(s.item)='string' and nullif(btrim(s.item#>>'{}'),'') is not null
    ),'[]'::jsonb) items from categories c
  )
  select coalesce(jsonb_agg(jsonb_build_object('label',label,'items',items) order by pos) filter(where jsonb_array_length(items)>0),'[]'::jsonb) from selected
$$;

-- One-time transformation of the live canonical document, preserving all rows and skills.
-- The old English display order is promoted to Knowledge; all omitted records follow it.
DO $migration$
DECLARE
  sid uuid; k jsonb; old jsonb; section text; cat text; sorted jsonb; n integer;
  row_caps jsonb := '{}'::jsonb; skill_caps jsonb := '{}'::jsonb; translations jsonb; website_caps jsonb;
BEGIN
  SELECT id INTO STRICT sid FROM vault.secrets WHERE name='career_radar_candidate_answers';
  PERFORM vault.update_secret(sid);
  SELECT decrypted_secret::jsonb INTO STRICT k FROM vault.decrypted_secrets WHERE id=sid;
  old:=coalesce(k->'cv_usage','{}'::jsonb);
  IF old ? 'limits' THEN RETURN; END IF;
  FOR section IN SELECT unnest(array['employment_history','education_history','projects']) LOOP
    WITH input AS (
      SELECT item,pos,coalesce(nullif(item->>'cv_id',''),section||':'||(pos-1)) old_id
      FROM jsonb_array_elements(case when jsonb_typeof(k->section)='array' then k->section else '[]'::jsonb end) WITH ORDINALITY r(item,pos)
    ), chosen AS (
      SELECT value, min(pos) pos
      FROM jsonb_array_elements_text(case when jsonb_typeof(old#>array['en','row_order',section])='array' then old#>array['en','row_order',section] else '[]'::jsonb end) WITH ORDINALITY t(value,pos)
      GROUP BY value
    )
    SELECT coalesce(jsonb_agg(item-'cv_id' ORDER BY chosen.pos NULLS LAST,input.pos),'[]'::jsonb),
      CASE WHEN jsonb_typeof(old#>array['en','row_order',section])='array' THEN count(chosen.pos)::integer ELSE count(*)::integer END
    INTO sorted,n FROM input LEFT JOIN chosen ON chosen.value=input.old_id;
    k:=jsonb_set(k,array[section],sorted,true);
    row_caps:=jsonb_set(row_caps,array[section],to_jsonb(n),true);
  END LOOP;
  FOR cat IN SELECT unnest(array['frontend','backend','databases','ai_and_llms','programming_languages','tools_and_infrastructure','integrations','additional_recorded_experience']) LOOP
    WITH input AS (
      SELECT item,pos FROM jsonb_array_elements(case when jsonb_typeof(k#>array['skills',cat])='array' then k#>array['skills',cat] else '[]'::jsonb end) WITH ORDINALITY s(item,pos)
    ), chosen AS (
      SELECT ref->>'value' value, min(gr.pos*100000+rr.pos) priority
      FROM jsonb_array_elements(case when jsonb_typeof(old#>'{en,skill_groups}')='array' then old#>'{en,skill_groups}' else '[]'::jsonb end) WITH ORDINALITY gr(g,pos)
      CROSS JOIN LATERAL jsonb_array_elements(coalesce(g->'refs','[]'::jsonb)) WITH ORDINALITY rr(ref,pos)
      WHERE ref->>'key'=cat GROUP BY ref->>'value'
    )
    SELECT coalesce(jsonb_agg(item ORDER BY chosen.priority NULLS LAST,input.pos),'[]'::jsonb),
      CASE WHEN jsonb_typeof(old#>'{en,skill_groups}')='array' THEN count(chosen.priority)::integer ELSE count(*)::integer END
    INTO sorted,n FROM input LEFT JOIN chosen ON chosen.value=input.item#>>'{}';
    IF k#>array['skills',cat] IS NOT NULL THEN k:=jsonb_set(k,array['skills',cat],sorted,true); END IF;
    skill_caps:=jsonb_set(skill_caps,array[cat],to_jsonb(n),true);
  END LOOP;
  SELECT coalesce(jsonb_object_agg(l.key,coalesce((SELECT jsonb_object_agg(t.value->>'hash',t.value->'value' order by t.key)
    FROM jsonb_each(l.value) t WHERE t.value->>'hash' ~ '^[0-9a-f]{1,8}$' AND t.value ? 'value'),'{}'::jsonb)),'{}'::jsonb)
  INTO translations FROM jsonb_each(coalesce(old->'translations','{}'::jsonb)) l;
  website_caps:=jsonb_build_object('employment_history',least(4,(row_caps->>'employment_history')::integer),
    'education_history',(row_caps->>'education_history')::integer,'projects',1,'skills',skill_caps);
  k:=jsonb_set(k,'{cv_usage}',jsonb_build_object(
    'limits',jsonb_build_object('cv',row_caps||jsonb_build_object('skills',skill_caps),'website',website_caps),
    'translations',translations,'show_grade',not(coalesce(old#>'{en,hidden}','[]'::jsonb)?'education.average_self_reported_out_of_10')
  ),true);
  PERFORM vault.update_secret(sid,k::text);
END $migration$;

CREATE OR REPLACE FUNCTION private.project_cv_editor()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  k jsonb;
  profile jsonb;
begin
  profile := private.project_cv_profile() - array['spanish','skills'];
  select decrypted_secret::jsonb into strict k from vault.decrypted_secrets
    where name = 'career_radar_candidate_answers';

  -- Render only current canonical Knowledge; archived CV snapshots are provenance.
  return profile || jsonb_strip_nulls(jsonb_build_object(
    'headline', private.cv_text(k#>'{background,headline}'),
    'phone', private.cv_text(k#>'{contact,phone}'),
    'email', private.cv_text(k#>'{contact,recruitment_email}'),
    'average', case when jsonb_typeof(k#>'{education,average_self_reported_out_of_10}') = 'number'
      and k#>'{cv_usage,show_grade}'='true'::jsonb
      then k#>>'{education,average_self_reported_out_of_10}' end,
    'skill_groups', private.cv_visible_skill_groups(k),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', private.cv_text(item->'name'),
        'description', private.cv_text(item->'description'),
        'url', private.cv_text(item->'url'),
        'stack', private.cv_strings(item->'stack'),
        'responsibilities', private.cv_strings(item->'responsibilities') || CASE WHEN jsonb_typeof(item#>'{metrics,current_candidate_confirmed}')='string' THEN jsonb_build_array(item#>'{metrics,current_candidate_confirmed}') ELSE '[]'::jsonb END
      ) order by pos)
      from private.cv_visible_rows(k,'projects') as projects
    ), '[]'::jsonb)
  ));
end $function$;

CREATE OR REPLACE FUNCTION private.project_cv_profile()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  k jsonb;
  modified timestamptz;
begin
  select decrypted_secret::jsonb, updated_at into k, modified
  from vault.decrypted_secrets where name = 'career_radar_candidate_answers';

  if jsonb_typeof(k) is distinct from 'object' then
    raise exception 'Candidate Knowledge unavailable' using errcode = 'P0002';
  end if;

  return jsonb_strip_nulls(jsonb_build_object(
    'version', 1,
    'updated_at', modified,
    'name', private.cv_text(k->'candidate'),
    'summary', private.cv_text(k#>'{background,en}'),
    'city', private.cv_text(k#>'{location,city}'),
    'country', private.cv_text(k#>'{location,country}'),
    'portfolio', private.cv_text(k#>'{contact,portfolio}'),
    'linkedin', private.cv_text(k#>'{contact,linkedin}'),
    'github', private.cv_text(k#>'{contact,github}'),
    'experience', coalesce((
      select jsonb_agg(jsonb_build_object(
        'role', private.cv_text(item->'role'),
        'employer', private.cv_text(item->'employer'),
        'period', private.cv_text(item->'period'),
        'responsibilities', private.cv_strings(item->'responsibilities')
      ) order by pos)
      from private.cv_visible_rows(k,'employment_history') as jobs
    ), '[]'::jsonb),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', private.cv_text(item->'name'),
        'description', private.cv_text(item->'description'),
        'stack', private.cv_strings(item->'stack')
      ) order by pos)
      from private.cv_visible_rows(k,'projects') as projects
    ), '[]'::jsonb),
    'education', coalesce((
      select jsonb_agg(jsonb_build_object(
        'course', private.cv_text(item->'course'),
        'institution', private.cv_text(item->'institution'),
        'period', private.cv_text(item->'period')
      ) order by pos)
      from private.cv_visible_rows(k,'education_history') as schools
    ), '[]'::jsonb),
    'skills', coalesce((
      select jsonb_agg(skill.value order by section.pos,skill.pos)
      from jsonb_array_elements(private.cv_visible_skill_groups(k)) with ordinality section(value,pos)
      cross join lateral jsonb_array_elements(section.value->'items') with ordinality skill(value,pos)
    ),'[]'::jsonb),
    'english', case
      when private.cv_text(k#>'{languages,english}') ~* '^fluent english' then 'Fluent'
      else private.cv_text(k#>'{languages,english}') end,
    'spanish', private.cv_text(k#>'{languages,spanish}')
  ));
end $function$;

-- CV has no independent persistent content editor. Existing public RPC stays available for
-- old clients, but cannot reintroduce references or bypass the Knowledge editor.
CREATE OR REPLACE FUNCTION private.write_cv_source(p_expected text,p_changes jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF auth.uid() IS NULL OR private.is_owner() IS NOT TRUE THEN
    RAISE EXCEPTION 'Workspace owner required' USING ERRCODE='42501';
  END IF;
  IF p_changes IS DISTINCT FROM '{}'::jsonb THEN
    RAISE EXCEPTION 'Edit content and order in Knowledge' USING ERRCODE='22023';
  END IF;
  RETURN private.read_cv_source();
END;
$$;

-- Convert the existing display data to ordered records once. No content is rewritten.
-- Fingerprints are the same UTF-16 FNV-1a used by the TypeScript publication code.
create function pg_temp.cv_fingerprint(s text) returns text language plpgsql immutable as $$
declare h bigint := 2166136261; c integer; i integer;
begin
  for i in 1..char_length(s) loop
    c:=ascii(substr(s,i,1));
    if c>65535 then
      h:=((h # (55296 + ((c-65536)/1024))::bigint)*16777619)%4294967296;
      c:=56320+((c-65536)%1024);
    end if;
    h:=((h # c::bigint)*16777619)%4294967296;
  end loop;
  return to_hex(h);
end $$;
create function pg_temp.cv_array_json(v jsonb) returns text language sql immutable as $$
  select '['||coalesce(string_agg(value::text,',' order by pos),'')||']'
  from jsonb_array_elements(v) with ordinality t(value,pos)
$$;
create function pg_temp.cv_entry_translations(t jsonb, src jsonb, dest jsonb, old_hash text) returns jsonb language plpgsql as $$
declare i integer; key text; newval jsonb;
begin
  if jsonb_typeof(dest) is distinct from 'array' or jsonb_array_length(src)<>jsonb_array_length(dest) then
    raise exception 'Translation entry count mismatch';
  end if;
  for i in 0..jsonb_array_length(src)-1 loop
    key:=pg_temp.cv_fingerprint((src->i)::text);newval:=dest->i;
    if t ? key and t->key is distinct from newval then raise exception 'Conflicting per-entry translation';end if;
    t:=jsonb_set(t,array[key],newval,true);
  end loop;
  return t-old_hash;
end $$;

do $migration$
declare
 sid uuid; k jsonb; old jsonb; fields jsonb; cats jsonb:='[]'::jsonb;
 tr jsonb; t jsonb; loc text; entry record; s jsonb; d jsonb; oldhash text;
 raw text; field text; sep text; english text; portuguese text; cat text;
 group_items jsonb; cvn integer; webn integer; translations jsonb;
 old_cv jsonb; old_editor jsonb;
begin
 select id into strict sid from vault.secrets where name='career_radar_candidate_answers';
 perform vault.update_secret(sid);
 select decrypted_secret::jsonb into strict k from vault.decrypted_secrets where id=sid;
 if jsonb_typeof(k->'skills')='array' and jsonb_typeof(k#>'{background,summary}')='array' then return;end if;
 if jsonb_typeof(k->'skills') is distinct from 'object' or jsonb_typeof(k#>'{background,en}') is distinct from 'string' or jsonb_typeof(k#>'{background,headline}') is distinct from 'string' then raise exception 'Unexpected Knowledge structure';end if;
 old:=k->'cv_usage';
 translations:=coalesce(old->'translations','{}'::jsonb);
 -- Migrate each locale from the complete string/list fingerprint to individual entries.
 for loc,t in select key,value from jsonb_each(translations) loop
   for field,sep in select * from (values ('en',E'\n'),('headline',' | ')) x(field,sep) loop
     raw:=k#>>array['background',field];oldhash:=pg_temp.cv_fingerprint(to_jsonb(raw)::text);
     s:=to_jsonb(string_to_array(raw,sep));
     if t ? oldhash then
       d:=to_jsonb(string_to_array(t->>oldhash,sep));
       t:=pg_temp.cv_entry_translations(t,s,d,oldhash);
     end if;
   end loop;
   for entry in
     select value from jsonb_array_elements(coalesce(k->'employment_history','[]'::jsonb))
     union all select value from jsonb_array_elements(coalesce(k->'projects','[]'::jsonb))
   loop
     foreach field in array array['responsibilities','stack'] loop
       s:=entry.value->field;
       if jsonb_typeof(s)='array' then
         oldhash:=pg_temp.cv_fingerprint(pg_temp.cv_array_json(s));
         if t ? oldhash then t:=pg_temp.cv_entry_translations(t,s,t->oldhash,oldhash); end if;
       end if;
     end loop;
   end loop;
   translations:=jsonb_set(translations,array[loc],t,true);
 end loop;
 fields:=k->'background';
 fields:=jsonb_set(fields-'en','{summary}',to_jsonb(string_to_array(fields->>'en',E'\n')),true);
 fields:=jsonb_set(fields,'{headline}',to_jsonb(string_to_array(fields->>'headline',' | ')),true);
 k:=jsonb_set(k,'{background}',fields);
 -- The former presentation order becomes Knowledge's actual array order.
 for cat,english,portuguese in select * from (values
  ('frontend','Frontend','Frontend'),('backend','Backend & APIs','Backend e APIs'),
  ('databases','Data','Dados'),('ai_and_llms','AI & LLMs','IA e LLMs'),
  ('programming_languages','Programming languages','Linguagens de programação'),
  ('tools_and_infrastructure','Tools & infrastructure','Ferramentas e infraestrutura'),
  ('integrations','Integrations','Integrações'),('additional_recorded_experience','Additional skills','Outras habilidades'),
  ('web_design_tools','Web design & creative tools','Design web e ferramentas criativas')
 ) x(cat,english,portuguese) loop
   if not (k->'skills' ? cat) then continue; end if;
   group_items:=k#>array['skills',cat];
   if cat='web_design_tools' then
     if (group_items-'tools')<>'{}'::jsonb then raise exception 'Unexpected web design fields';end if;
     group_items:=group_items->'tools';
   end if;
   if jsonb_typeof(group_items) is distinct from 'array' then raise exception 'Unexpected skill category'; end if;
   cvn:=private.cv_publication_limit(old#>array['limits','cv','skills',cat]);
   webn:=private.cv_publication_limit(old#>array['limits','website','skills',cat]);
   cats:=cats||jsonb_build_array(jsonb_build_object('label',english,'items',group_items,'limits',jsonb_build_object('cv',cvn,'website',webn)));
   if english<>portuguese then
     t:=coalesce(translations->'pt','{}'::jsonb);
     t:=jsonb_set(t,array[pg_temp.cv_fingerprint(to_jsonb(english)::text)],to_jsonb(portuguese),true);
     translations:=jsonb_set(translations,'{pt}',t,true);
   end if;
 end loop;
 if jsonb_array_length(cats)<>(select count(*) from jsonb_each(k->'skills')) then raise exception 'Unmigrated skill category';end if;
 k:=jsonb_set(k,'{skills}',cats);
 old:=jsonb_set(old,'{translations}',translations,true);
 old:=jsonb_set(old,'{limits,cv}',((old#>'{limits,cv}')-'skills')||jsonb_build_object('summary',jsonb_array_length(fields->'summary'),'headline',jsonb_array_length(fields->'headline')));
 old:=jsonb_set(old,'{limits,website}',((old#>'{limits,website}')-'skills')||jsonb_build_object('summary',2,'headline',jsonb_array_length(fields->'headline'),'experience_summary',jsonb_build_object('start',2,'count',greatest(0,jsonb_array_length(fields->'summary')-2))));
 k:=jsonb_set(k,'{cv_usage}',old);
 -- Preserve the existing public presentation, but make it editable.
 raw:='Open to full-time roles';
 k:=jsonb_set(k,'{availability,public_label}',to_jsonb(raw),true);
 translations:=jsonb_set(translations,'{pt}',coalesce(translations->'pt','{}'::jsonb)||jsonb_build_object(pg_temp.cv_fingerprint(to_jsonb(raw)::text),'Busco vaga em tempo integral'),true);
 k:=jsonb_set(k,'{cv_usage,translations}',translations);
 perform vault.update_secret(sid,k::text);
end $migration$;

create or replace function private.cv_visible_skill_groups(k jsonb)
returns jsonb language sql immutable set search_path='' as $$
  with groups as (
    select value,pos from jsonb_array_elements(case when jsonb_typeof(k->'skills')='array' then k->'skills' else '[]'::jsonb end) with ordinality g(value,pos)
  ), selected as (
    select g.value->>'label' label,g.pos,coalesce((
      select jsonb_agg(s.item order by s.pos)
      from jsonb_array_elements(private.cv_strings(g.value->'items')) with ordinality s(item,pos)
      where s.pos<=private.cv_publication_limit(g.value#>'{limits,cv}')
        and nullif(btrim(s.item#>>'{}'),'') is not null
    ),'[]'::jsonb) items from groups g where jsonb_typeof(g.value->'label')='string'
  )
  select coalesce(jsonb_agg(jsonb_build_object('label',label,'items',items) order by pos) filter(where jsonb_array_length(items)>0),'[]'::jsonb) from selected
$$;
create or replace function private.cv_background_text(k jsonb, field text, separator text)
returns text language sql immutable set search_path='' as $$
  select coalesce(string_agg(btrim(v#>>'{}'),separator order by pos),'')
  from jsonb_array_elements(case when jsonb_typeof(k#>array['background',field])='array' then k#>array['background',field] else '[]'::jsonb end) with ordinality a(v,pos)
  where pos<=private.cv_publication_limit(k#>array['cv_usage','limits','cv',field])
    and jsonb_typeof(v)='string' and nullif(btrim(v#>>'{}'),'') is not null
$$;
revoke all on function private.cv_background_text(jsonb,text,text) from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.project_cv_editor()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  k jsonb;
  profile jsonb;
begin
  profile := private.project_cv_profile() - array['spanish','skills'];
  select decrypted_secret::jsonb into strict k from vault.decrypted_secrets
    where name = 'career_radar_candidate_answers';

  -- Render only current canonical Knowledge; archived CV snapshots are provenance.
  return profile || jsonb_strip_nulls(jsonb_build_object(
    'headline', private.cv_background_text(k,'headline',' | '),
    'phone', private.cv_text(k#>'{contact,phone}'),
    'email', private.cv_text(k#>'{contact,recruitment_email}'),
    'average', case when jsonb_typeof(k#>'{education,average_self_reported_out_of_10}') = 'number'
      and k#>'{cv_usage,show_grade}'='true'::jsonb
      then k#>>'{education,average_self_reported_out_of_10}' end,
    'skill_groups', private.cv_visible_skill_groups(k),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', private.cv_text(item->'name'),
        'description', private.cv_text(item->'description'),
        'url', private.cv_text(item->'url'),
        'stack', private.cv_strings(item->'stack'),
        'responsibilities', private.cv_strings(item->'responsibilities') || CASE WHEN jsonb_typeof(item#>'{metrics,current_candidate_confirmed}')='string' THEN jsonb_build_array(item#>'{metrics,current_candidate_confirmed}') ELSE '[]'::jsonb END
      ) order by pos)
      from private.cv_visible_rows(k,'projects') as projects
    ), '[]'::jsonb)
  ));
end $function$;

CREATE OR REPLACE FUNCTION private.project_cv_profile()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  k jsonb;
  modified timestamptz;
begin
  select decrypted_secret::jsonb, updated_at into k, modified
  from vault.decrypted_secrets where name = 'career_radar_candidate_answers';

  if jsonb_typeof(k) is distinct from 'object' then
    raise exception 'Candidate Knowledge unavailable' using errcode = 'P0002';
  end if;

  return jsonb_strip_nulls(jsonb_build_object(
    'version', 1,
    'updated_at', modified,
    'name', private.cv_text(k->'candidate'),
    'summary', private.cv_background_text(k,'summary',E'\n'),
    'city', private.cv_text(k#>'{location,city}'),
    'country', private.cv_text(k#>'{location,country}'),
    'portfolio', private.cv_text(k#>'{contact,portfolio}'),
    'linkedin', private.cv_text(k#>'{contact,linkedin}'),
    'github', private.cv_text(k#>'{contact,github}'),
    'experience', coalesce((
      select jsonb_agg(jsonb_build_object(
        'role', private.cv_text(item->'role'),
        'employer', private.cv_text(item->'employer'),
        'period', private.cv_text(item->'period'),
        'responsibilities', private.cv_strings(item->'responsibilities')
      ) order by pos)
      from private.cv_visible_rows(k,'employment_history') as jobs
    ), '[]'::jsonb),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', private.cv_text(item->'name'),
        'description', private.cv_text(item->'description'),
        'stack', private.cv_strings(item->'stack')
      ) order by pos)
      from private.cv_visible_rows(k,'projects') as projects
    ), '[]'::jsonb),
    'education', coalesce((
      select jsonb_agg(jsonb_build_object(
        'course', private.cv_text(item->'course'),
        'institution', private.cv_text(item->'institution'),
        'period', private.cv_text(item->'period')
      ) order by pos)
      from private.cv_visible_rows(k,'education_history') as schools
    ), '[]'::jsonb),
    'skills', coalesce((
      select jsonb_agg(skill.value order by section.pos,skill.pos)
      from jsonb_array_elements(private.cv_visible_skill_groups(k)) with ordinality section(value,pos)
      cross join lateral jsonb_array_elements(section.value->'items') with ordinality skill(value,pos)
    ),'[]'::jsonb),
    'english', case
      when private.cv_text(k#>'{languages,english}') ~* '^fluent english' then 'Fluent'
      else private.cv_text(k#>'{languages,english}') end,
    'spanish', private.cv_text(k#>'{languages,spanish}')
  ));
end $function$;


create or replace function private.cv_source_payload(k jsonb, modified timestamptz)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'updated_at', modified,
    'revision', encode(sha256(convert_to(k::text,'UTF8')),'hex'),
    'source', coalesce((
      select jsonb_object_agg(key,value) from jsonb_each(k)
      where key in ('candidate','contact','location','background','availability','education','education_history',
                    'employment_history','projects','skills','languages','cv_usage')
    ),'{}'::jsonb)
  )
$$;

-- Canonical history dates: YYYY, YYYY-MM or YYYY-MM-DD; omitted end_date = ongoing.
-- Derived periods are output-only, not stored on the Knowledge records.
CREATE OR REPLACE FUNCTION private.cv_history_date_label(v text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 select case
 when v ~ '^[1-9][0-9]{3}$' then v
 when v ~ '^[1-9][0-9]{3}-(0[1-9]|1[0-2])(-([0-2][0-9]|3[01]))?$'
 then (array['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'])[substring(v,6,2)::integer]||' '||left(v,4)
 end
$$;
REVOKE ALL ON FUNCTION private.cv_history_date_label(text) FROM public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.cv_history_period(item jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 select case when private.cv_history_date_label(item->>'start_date') is not null
 then private.cv_history_date_label(item->>'start_date')||'–'||coalesce(private.cv_history_date_label(item->>'end_date'),'Present')
 else private.cv_text(item->'period') end
$$;
REVOKE ALL ON FUNCTION private.cv_history_period(jsonb) FROM public,anon,authenticated,service_role;

-- Compatibility for already deployed consumers: derive the period on read.
-- The canonical Vault document itself never contains these projected strings.
CREATE OR REPLACE FUNCTION private.cv_source_payload(k jsonb, modified timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 select jsonb_build_object(
   'updated_at',modified,
   'revision',encode(sha256(convert_to(k::text,'UTF8')),'hex'),
   'source',coalesce((
     select jsonb_object_agg(key,case
       when key in ('employment_history','education_history') and jsonb_typeof(value)='array' then
         (select coalesce(jsonb_agg(
           case when jsonb_typeof(item)='object' and private.cv_history_period(item) is not null
             then item||jsonb_build_object('period',private.cv_history_period(item)) else item end
           order by pos),'[]'::jsonb) from jsonb_array_elements(value) with ordinality a(item,pos))
       else value end)
     from jsonb_each(k)
     where key in ('candidate','contact','location','background','education','education_history',
                   'employment_history','projects','skills','languages','cv_usage')
   ),'{}'::jsonb)
 )
$$;

-- Automatic CV generation uses the same computed period as the website and manual CV.
CREATE OR REPLACE FUNCTION private.cv_visible_rows(k jsonb, section text)
RETURNS TABLE(item jsonb,pos bigint) LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 select case when section in ('employment_history','education_history')
   and private.cv_history_period(candidate.item) is not null
   then candidate.item||jsonb_build_object('period',private.cv_history_period(candidate.item)) else candidate.item end,candidate.pos
 from jsonb_array_elements(case when jsonb_typeof(k->section)='array' then k->section else '[]'::jsonb end)
 with ordinality as candidate(item,pos)
 where jsonb_typeof(candidate.item)='object'
 and candidate.pos <= private.cv_publication_limit(k#>array['cv_usage','limits','cv',section])
 order by candidate.pos
$$;

-- Owner editor enforces the same canonical fields on future saves.
CREATE OR REPLACE FUNCTION private.validate_knowledge_history(rows jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE item jsonb; result jsonb:='[]'::jsonb; s text; e text; date_precision integer;
BEGIN
 IF jsonb_typeof(rows) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'History must be a list' USING ERRCODE='22023'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(rows) LOOP
  IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR item ?| array['period','documented_contract_start','documented_contract_end'] THEN
   RAISE EXCEPTION 'Use Start date and End date, not Period or contract dates' USING ERRCODE='22023';
  END IF;
  s:=item->>'start_date'; e:=nullif(item->>'end_date','');
  IF jsonb_typeof(item->'start_date') IS DISTINCT FROM 'string' OR private.cv_history_date_label(s) IS NULL OR
    (e IS NOT NULL AND (jsonb_typeof(item->'end_date') IS DISTINCT FROM 'string' OR private.cv_history_date_label(e) IS NULL)) THEN
   RAISE EXCEPTION 'Use YYYY, YYYY-MM or YYYY-MM-DD for history dates' USING ERRCODE='22023';
  END IF;
  IF length(s)=10 THEN PERFORM s::date; END IF;
  IF length(e)=10 THEN PERFORM e::date; END IF;
  IF e IS NOT NULL THEN
   date_precision:=least(length(s),length(e));
   IF left(e,date_precision)<left(s,date_precision) THEN RAISE EXCEPTION 'End date precedes start date' USING ERRCODE='22023'; END IF;
  ELSE item:=item-'end_date';
  END IF;
  result:=result||jsonb_build_array(item);
 END LOOP;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION private.validate_knowledge_history(jsonb) FROM public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.write_knowledge_field(p_identity boolean, p_key text, p_expected jsonb, p_replacement jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare
 secret_id uuid;
 doc jsonb;
 actual jsonb;
 replacement jsonb;
begin
 if auth.uid() is null or not private.is_owner() then
  raise exception 'Owner access required' using errcode='42501';
 end if;
 if p_identity is null or nullif(btrim(p_key),'') is null or
    jsonb_typeof(p_replacement) is distinct from 'array' or jsonb_array_length(p_replacement)<>1 then
  raise exception 'Invalid knowledge field' using errcode='22023';
 end if;
 select id into strict secret_id from vault.secrets
 where name=case when p_identity then 'career_radar_candidate_identity' else 'career_radar_candidate_answers' end;
 perform vault.update_secret(secret_id);
 select decrypted_secret::jsonb into strict doc from vault.decrypted_secrets where id=secret_id;
 if jsonb_typeof(doc) is distinct from 'object' then
  raise exception 'Unexpected knowledge format' using errcode='22023';
 end if;
 actual:=case when doc ? p_key then jsonb_build_array(doc->p_key) else '[]'::jsonb end;
 if actual is distinct from p_expected then
  raise exception 'Field changed. Reload before saving.' using errcode='40001';
 end if;
 replacement:=p_replacement->0;
 if not p_identity and p_key in ('employment_history','education_history') then
  replacement:=private.validate_knowledge_history(replacement);
 end if;
 perform vault.update_secret(secret_id,jsonb_set(doc,array[p_key],replacement,true)::text);
 return private.read_candidate_knowledge();
end $$;

-- Resume each recruiting mailbox from the last fully checked cutoff.
create table private.follow_up_scans (
  mailbox text primary key check (mailbox <> '' and mailbox = lower(btrim(mailbox))),
  scanned_through timestamptz not null check (isfinite(scanned_through))
);
alter table private.follow_up_scans enable row level security;
revoke all on private.follow_up_scans from public, anon, authenticated, service_role;
grant select, insert, update on private.follow_up_scans to service_role;

create function private.advance_follow_up_scan(p_mailbox text, p_run uuid, p_scanned_through timestamptz)
returns timestamptz language plpgsql security invoker set search_path = '' as $$
declare
  address text := lower(btrim(p_mailbox));
begin
  if address is null or address = '' or p_run is null or p_scanned_through is null
     or not isfinite(p_scanned_through) or p_scanned_through > clock_timestamp() then
    raise exception 'Valid mailbox, run and completed scan cutoff required' using errcode = '22023';
  end if;

  perform 1 from private.recruiting_claims
  where resource = 'follow-up:' || address and run_id = p_run and expires_at > clock_timestamp()
  for share;
  if not found then
    raise exception 'Active Gmail scan claim required' using errcode = '42501';
  end if;

  insert into private.follow_up_scans as marker (mailbox, scanned_through)
  values (address, p_scanned_through)
  on conflict (mailbox) do update set scanned_through = excluded.scanned_through
  where marker.scanned_through < excluded.scanned_through;

  return (select scanned_through from private.follow_up_scans where mailbox = address);
end
$$;
revoke all on function private.advance_follow_up_scan(text, uuid, timestamptz) from public, anon, authenticated;
grant execute on function private.advance_follow_up_scan(text, uuid, timestamptz) to service_role;

create function private.read_follow_up_scan()
returns timestamptz language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_owner() then
    raise exception 'Workspace owner required' using errcode = '42501';
  end if;

  return (
    select marker.scanned_through
    from vault.decrypted_secrets as secret
    join private.follow_up_scans as marker on marker.mailbox =
      lower(private.cv_text(secret.decrypted_secret::jsonb #> '{contact,recruitment_email}'))
    where secret.name = 'career_radar_candidate_answers'
  );
end
$$;
revoke all on function private.read_follow_up_scan() from public, anon, authenticated, service_role;
grant execute on function private.read_follow_up_scan() to authenticated;

create function public.get_follow_up_scan()
returns timestamptz language sql stable security invoker set search_path = '' as $$
  select private.read_follow_up_scan()
$$;
revoke all on function public.get_follow_up_scan() from public, anon, authenticated, service_role;
grant execute on function public.get_follow_up_scan() to authenticated;

-- Preserve the live structured Knowledge availability label for the public site.
CREATE OR REPLACE FUNCTION private.cv_source_payload(k jsonb, modified timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 select jsonb_build_object(
   'updated_at',modified,
   'revision',encode(sha256(convert_to(k::text,'UTF8')),'hex'),
   'source',coalesce((
     select jsonb_object_agg(key,case
       when key in ('employment_history','education_history') and jsonb_typeof(value)='array' then
         (select coalesce(jsonb_agg(
           case when jsonb_typeof(item)='object' and private.cv_history_period(item) is not null
             then item||jsonb_build_object('period',private.cv_history_period(item)) else item end
           order by pos),'[]'::jsonb) from jsonb_array_elements(value) with ordinality a(item,pos))
       else value end)
     from jsonb_each(k)
     where key in ('candidate','contact','location','background','availability','education','education_history',
                   'employment_history','projects','skills','languages','cv_usage')
   ),'{}'::jsonb)
 )
$$;
