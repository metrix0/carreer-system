begin;
do $$
declare
 j uuid;
 run uuid:=gen_random_uuid();
 grant_key text;
 ver uuid:=gen_random_uuid();
 sample text:=encode(convert_to('%PDF-1.4 test %%EOF','UTF8'),'base64');
begin
 insert into public.applications(source_key,company,position,importance,portal,contract_type,requirements,importance_reason,source_url,remote,eligibility)
 values(gen_random_uuid()::text,'Test','Role',5,'Test','Full time','Test','Test','https://example.test','Remote','Eligible') returning id into j;
 begin
  perform private.issue_cv_ticket(j,run);
  raise exception 'Missing claim accepted';
 exception when insufficient_privilege then null;
 end;
 assert private.recruiting_claim('application:'||j,run,'acquire');
 grant_key:=private.issue_cv_ticket(j,run);
 update public.applications set importance=4 where id=j;
 begin
  perform public.exchange_apply_cv(j,grant_key,ver,sample,'en');
  raise exception 'Stale job accepted';
 exception when insufficient_privilege then null;
 end;
 grant_key:=private.issue_cv_ticket(j,run);
 assert private.recruiting_claim('application:'||j,run,'release');
 begin
  perform public.exchange_apply_cv(j,grant_key,ver,sample,'en');
  raise exception 'Expired claim accepted';
 exception when insufficient_privilege then null;
 end;
 assert private.recruiting_claim('application:'||j,run,'acquire');
 update public.applications set importance=5 where id=j;
 grant_key:=private.issue_cv_ticket(j,run);
 perform set_config('test.ticket',grant_key,true);
 perform set_config('test.job',j::text,true);
 perform set_config('test.ver',ver::text,true);
 assert not has_function_privilege('anon','private.issue_cv_ticket(uuid,uuid)','execute');
 assert not has_function_privilege('authenticated','private.project_cv_editor()','execute');
 assert not has_function_privilege('anon','private.project_cv_profile()','execute');
 assert not has_table_privilege('anon','public.application_cvs','select');
end $$;
set local role anon;
do $$
declare
 j uuid:=current_setting('test.job')::uuid;
 ticket text:=current_setting('test.ticket');
 ver uuid:=current_setting('test.ver')::uuid;
 sample text:=encode(convert_to('%PDF-1.4 test %%EOF','UTF8'),'base64');
begin
 begin
  perform public.exchange_apply_cv(j,repeat('0',64),null,null,'en');
  raise exception 'Invalid ticket accepted';
 exception when insufficient_privilege then null;
 end;
 assert (public.exchange_apply_cv(j,ticket,ver,sample,'en')->>'version_id')::uuid=ver;
 begin
  perform public.exchange_apply_cv(j,ticket,null,null,'en');
  raise exception 'Consumed ticket accepted';
 exception when insufficient_privilege then null;
 end;
end $$;
set local role authenticated;
do $$ begin
 assert not exists(select from public.application_cvs);
 begin
  perform public.get_cv_editor();
  raise exception 'Non-owner editor access';
 exception when insufficient_privilege then null;
 end;
end $$;
rollback;
