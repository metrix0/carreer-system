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
create or replace view private.apply_queue with (security_invoker=true) as
 select * from private.eligible_forms where importance between 0 and 4;

-- Five-star jobs allow form preparation and a live handoff only.
create view private.review_queue with (security_invoker=true) as
 select * from private.eligible_forms where importance=5;
revoke all on private.eligible_forms,private.review_queue from public,anon,authenticated;
grant select on private.eligible_forms,private.review_queue to service_role;
