-- The board pages by primary key and sorts in memory. The Apply queue
-- checks blockers by application_id, which retains its own index.
set local lock_timeout = '2s';
drop index if exists public.applications_submitted_at, public.tasks_queue restrict;

-- To restore the previous indexes if query patterns change:
-- create index applications_submitted_at on public.applications(submitted_at) where submission_verified;
-- create index tasks_queue on public.tasks(status,last_stage,deadline);
