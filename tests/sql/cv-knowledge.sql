-- Transactional verification against disposable Vault secrets only.
begin;
do $$
declare
 a text:='synthetic_cv_answers_'||gen_random_uuid()::text;
 b text:='synthetic_cv_identity_'||gen_random_uuid()::text;
 f regprocedure;
 def text;
begin
 perform vault.create_secret('{"candidate":"Example","source_documents":{"cv_en":{"text":"Example\nEngineer | Web\nSUMMARY\nBuilds tools.\nTECH STACK"},"cv_pt_br":{"text":"Example\nEngenharia | Web\nRESUMO\nCrio sites.\nTECH STACK"}}}',a);
 perform vault.create_secret('{"private":"DO_NOT_RETURN"}',b);
 foreach f in array array[
  'private.project_cv_profile()'::regprocedure,'private.project_cv_editor()'::regprocedure,
  'private.read_cv_profile()'::regprocedure,'private.read_cv_editor()'::regprocedure,
  'private.read_cv_editor_languages()'::regprocedure,'private.read_candidate_knowledge()'::regprocedure,
  'private.write_knowledge_field(boolean,text,jsonb,jsonb)'::regprocedure,
  'private.read_cv_knowledge()'::regprocedure,'public.save_cv_knowledge(jsonb,jsonb)'::regprocedure
 ] loop
  def:=pg_get_functiondef(f);
  def:=replace(replace(def,'career_radar_candidate_answers',a),'career_radar_candidate_identity',b);
  def:=replace(replace(replace(replace(replace(replace(replace(def,
   'private.read_cv_profile','pg_temp.read_cv_profile'),
   'private.read_cv_editor_languages','pg_temp.read_cv_editor_languages'),
   'private.read_cv_editor','pg_temp.read_cv_editor'),
   'private.read_candidate_knowledge','pg_temp.read_candidate_knowledge'),
   'private.write_knowledge_field','pg_temp.write_knowledge_field'),
   'private.read_cv_knowledge','pg_temp.read_cv_knowledge'),
   'public.save_cv_knowledge','pg_temp.save_cv_knowledge');
  def:=replace(replace(def,'private.project_cv_profile','pg_temp.project_cv_profile'),'private.project_cv_editor','pg_temp.project_cv_editor');
  def:=replace(def,'private.is_owner()','true');
  assert position('career_radar_candidate' in def)=0 and position('pg_temp.' in def)>0;
  execute def;
 end loop;
 perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
end $$;
do $$
declare result jsonb;
begin
 result:=pg_temp.read_cv_knowledge();
 assert result->'cv_override_expected'='[]'::jsonb;
 assert result->>'name'='Example';
 result:=pg_temp.save_cv_knowledge('[]','{"en":{"summary":"CV-specific wording"}}');
 assert result#>>'{cv_override_expected,0,en,summary}'='CV-specific wording';
 assert result->>'name'='Example' and position('DO_NOT_RETURN' in result::text)=0;
 assert pg_temp.read_candidate_knowledge()#>>'{knowledge,cv_overrides,en,summary}'='CV-specific wording';
 begin
   perform pg_temp.save_cv_knowledge('[]','{"en":{"summary":"Stale edit"}}');
   raise exception 'Stale write accepted';
 exception when serialization_failure then null;
 end;
 assert not has_function_privilege('anon','public.get_cv_knowledge()','execute');
 assert not has_function_privilege('anon','public.save_cv_knowledge(jsonb,jsonb)','execute');
end $$;
set local role authenticated;
do $$ begin
 begin
  perform public.get_cv_knowledge();
  raise exception 'Non-owner read accepted';
 exception when insufficient_privilege then null;
 end;
 begin
  perform public.save_cv_knowledge('[]','{}');
  raise exception 'Non-owner write accepted';
 exception when insufficient_privilege then null;
 end;
end $$;
rollback;
