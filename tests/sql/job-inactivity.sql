begin;
do $$
declare
 j uuid;
 t uuid;
 old_date timestamptz:=now()-interval '1440 hours';
 thread text:='synthetic_'||gen_random_uuid()::text;
begin
 for i in 1..3 loop
  insert into public.applications(source_key,company,position,created_at,updated_at,submission_verified,confirmation,submitted_at,
    importance,portal,source_url,requirements,importance_reason,eligibility,contract_type)
  values('synthetic:'||gen_random_uuid(),'Test','Role',old_date,old_date,i<>1,'Receipt',
    case i when 2 then old_date when 3 then old_date+interval '1 second' end,
    3,'Test','https://example.test','Test','Test','Test','Test') returning id into j;
  assert (select in_trash=(i=2) from public.dashboard_jobs where id=j);
  if i=1 then
   insert into public.tasks(application_id,last_stage,gmail_thread_id,url,positive_at,title,responsible,created_at)
    values(j,'discovered',thread,'https://mail.google.com/mail/u/0/#all/'||thread,old_date,'Test','Candidate',old_date) returning id into t;
   assert (select in_trash from public.dashboard_jobs where id=j);
   assert not exists(select from private.apply_queue where id=j);
   update public.tasks set title='New reply' where id=t;
   assert (select not in_trash from public.dashboard_jobs where id=j);
  elsif i=2 then
   update public.applications set updated_at=now() where id=j;
   assert (select not in_trash and submission_verified and submitted_at=old_date from public.dashboard_jobs where id=j);
  end if;
 end loop;
end $$;
set local role authenticated;
do $$ begin
 assert not exists(select from public.dashboard_jobs);
 assert not has_table_privilege('anon','public.dashboard_jobs','select');
end $$;
rollback;
