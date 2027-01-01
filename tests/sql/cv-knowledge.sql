-- Transactional verification against disposable Vault secrets only.
begin;
do $$
declare
 a text:='synthetic_cv_answers_'||gen_random_uuid()::text;
 f regprocedure; def text;
begin
 perform vault.create_secret('{"candidate":"Example","background":{"en":"Old","pt_br":"Original"},"headline":{"en":"Engineer"},"source_documents":{"secret":"DO_NOT_RETURN"},"compensation":{"pay":1000}}',a);
 foreach f in array array['private.read_cv_canonical()'::regprocedure,'private.write_cv_canonical(text,jsonb)'::regprocedure] loop
  def:=replace(pg_get_functiondef(f),'career_radar_candidate_answers',a);
  def:=replace(replace(def,'private.read_cv_canonical','pg_temp.read_cv_canonical'),'private.write_cv_canonical','pg_temp.write_cv_canonical');
  def:=replace(def,'private.is_owner()','true');
  assert position('career_radar_candidate' in def)=0;
  execute def;
 end loop;
 perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
end $$;
do $$
declare result jsonb; revision text;
begin
 result:=pg_temp.read_cv_canonical();
 revision:=result->>'revision';
 assert result#>>'{knowledge,background,en}'='Old';
 assert not (result->'knowledge' ? 'source_documents');
 assert not (result->'knowledge' ? 'compensation');
 result:=pg_temp.write_cv_canonical(revision,'{"background":{"en":"New","pt_br":"Original"}}');
 assert result#>>'{knowledge,background,en}'='New';
 assert result#>>'{knowledge,background,pt_br}'='Original';
 assert not (result->'knowledge' ? 'cv_overrides');
 begin
   perform pg_temp.write_cv_canonical(revision,'{"background":{"en":"Stale"}}');
   raise exception 'Stale update accepted';
 exception when serialization_failure then null;
 end;
 begin
   perform pg_temp.write_cv_canonical(result->>'revision','{"compensation":{}}');
   raise exception 'Unrelated write accepted';
 exception when invalid_parameter_value then null;
 end;
 assert not has_function_privilege('anon','public.get_cv_canonical()','execute');
 assert not has_function_privilege('anon','public.save_cv_canonical(text,jsonb)','execute');
end $$;
set local role authenticated;
do $$ begin
 begin
  perform public.get_cv_canonical();
  raise exception 'Non-owner read accepted';
 exception when insufficient_privilege then null;
 end;
 begin
  perform public.save_cv_canonical('invalid','{}');
  raise exception 'Non-owner write accepted';
 exception when insufficient_privilege then null;
 end;
end $$;
rollback;
