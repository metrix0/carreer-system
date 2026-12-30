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
