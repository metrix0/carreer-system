begin;
do $$
declare
 j uuid; test_key text := gen_random_uuid()::text;
begin
 begin
  insert into public.applications(source_key,company,position) values(test_key,'Preview','Test');
  raise exception 'Unrated job accepted';
 exception when raise_exception then
  if sqlerrm not like 'Gather requires%' then raise; end if;
 end;
 insert into public.applications(source_key,company,position,importance,portal,contract_type,requirements,importance_reason,source_url,remote,eligibility)
 values(test_key,'Preview','Test',5,'sample','CLT','Test','Test','https://example.com','Remote','Eligible') returning id into j;
 if exists(select from private.apply_queue where id=j) then raise exception 'Manual job visible'; end if;
 assert exists(select from private.review_queue where id=j);
 update public.applications set source_data='{"review_ready_at":"test"}' where id=j;
 assert not exists(select from private.review_queue where id=j);
 update public.applications set importance=0 where id=j;
 assert not exists(select from private.apply_queue where id=j);
 update public.applications set source_data='{}' where id=j;
 assert not exists(select from private.review_queue where id=j);
 if not exists(select from private.apply_queue where id=j) then raise exception 'Zero incorrectly excluded'; end if;
 begin
  update public.applications set importance=6 where id=j;
  raise exception 'Invalid importance accepted';
 exception when check_violation then null;
 end;
 insert into public.portal_sessions(portal,state,url) values(test_key,'offline','https://example.com');
 insert into public.tasks(application_id,title,last_stage,responsible,gmail_thread_id,url,positive_at)
 values(j,'Test','discovered','Candidate',test_key,'https://mail.google.com/mail/u/0/#all/'||test_key,now());
end $$;
set local role authenticated;
select count(*) as non_owner_visible from public.portal_sessions;
rollback;
