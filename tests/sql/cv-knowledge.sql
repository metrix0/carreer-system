-- Transactional verification against disposable Vault secrets only.
begin;
do $$
declare
 a text:='synthetic_cv_answers_'||gen_random_uuid()::text;
 f regprocedure; def text;
begin
 perform vault.create_secret('{"candidate":"Example","background":{"en":"Old"},"source_documents":{"secret":"DO_NOT_RETURN"},"compensation":{"pay":1000}}',a);
 foreach f in array array['private.read_cv_source()'::regprocedure,'private.write_cv_source(text,jsonb)'::regprocedure] loop
  def:=replace(pg_get_functiondef(f),'career_radar_candidate_answers',a);
  def:=replace(replace(def,'private.read_cv_source','pg_temp.read_cv_source'),'private.write_cv_source','pg_temp.write_cv_source');
  def:=replace(def,'private.is_owner()','true');
  assert position('career_radar_candidate' in def)=0;
  execute def;
 end loop;
 perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
end $$;
do $$
declare result jsonb; revision text;
begin
 result:=pg_temp.read_cv_source();
 revision:=result->>'revision';
 assert result#>>'{source,background,en}'='Old';
 assert not (result->'source' ? 'source_documents');
 assert not (result->'source' ? 'compensation');
 begin
   perform pg_temp.write_cv_source(revision,'{"background":{"en":"New"}}');
   raise exception 'Separate CV write accepted';
 exception when invalid_parameter_value then null;
 end;
 assert pg_temp.read_cv_source()#>>'{source,background,en}'='Old';
 assert (select jsonb_agg(item->>'role' order by pos) from private.cv_visible_rows(
   '{"employment_history":[{"role":"New"},{"role":"Second"},{"role":"Third"}],"cv_usage":{"limits":{"cv":{"employment_history":2}}}}','employment_history'))='["New","Second"]'::jsonb;
 assert private.cv_visible_skill_groups(
   '{"skills":{"frontend":["New","Second","Third"]},"cv_usage":{"limits":{"cv":{"skills":{"frontend":2}}}}}')=
   '[{"label":"Frontend","items":["New","Second"]}]'::jsonb;
 assert not has_function_privilege('anon','public.get_cv_source()','execute');
 assert not has_function_privilege('anon','public.save_cv_source(text,jsonb)','execute');
end $$;
set local role authenticated;
do $$ begin
 begin
  perform public.get_cv_source();
  raise exception 'Non-owner read accepted';
 exception when insufficient_privilege then null;
 end;
 begin
  perform public.save_cv_source('invalid','{}');
  raise exception 'Non-owner write accepted';
 exception when insufficient_privilege then null;
 end;
end $$;
rollback;

