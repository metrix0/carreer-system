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

-- A positive thread may arrive before a submission receipt is reconciled.
create or replace view private.apply_queue with (security_invoker=true) as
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
 and not exists (select 1 from public.tasks p where p.application_id=a.id and p.positive_at is not null)
 and not exists (select 1 from public.tasks t where t.application_id=a.id
   and t.status<>'completed' and t.responsible='Candidate' and t.notes not like '[dismissed]%');
