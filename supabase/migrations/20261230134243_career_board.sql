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
