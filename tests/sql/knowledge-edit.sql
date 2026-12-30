-- Exercise the same functions against two disposable Vault records. No live records are read or modified.
begin;
do $$
declare
 a text:='synthetic_answers_'||gen_random_uuid()::text;
 b text:='synthetic_identity_'||gen_random_uuid()::text;
 def text;
 f regprocedure;
begin
 perform vault.create_secret('{"salary":{"min":10},"untouched":false,"blank":null}',a);
 perform vault.create_secret('{"field":"sample"}',b);
 foreach f in array array['private.read_candidate_knowledge()'::regprocedure,
                           'private.write_knowledge_field(boolean,text,jsonb,jsonb)'::regprocedure] loop
   def:=pg_get_functiondef(f);
   def:=replace(replace(def,'career_radar_candidate_answers',a),'career_radar_candidate_identity',b);
   def:=replace(replace(def,'private.read_candidate_knowledge','pg_temp.read_candidate_knowledge'),
                           'private.write_knowledge_field','pg_temp.write_knowledge_field');
   def:=replace(def,'private.is_owner()','true');
   assert position('career_radar_candidate' in def)=0 and position('pg_temp.' in def)>0;
   execute def;
 end loop;
 perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
end $$;
do $$
declare result jsonb;
begin
 result:=pg_temp.write_knowledge_field(false,'salary','[{"min":10}]','[{"min":20}]');
 assert result#>>'{knowledge,salary,min}'='20';
 result:=pg_temp.write_knowledge_field(false,'gather_prerequisites','[]','[{"remote":true}]');
 assert result#>>'{knowledge,gather_prerequisites,remote}'='true';
 result:=pg_temp.write_knowledge_field(true,'field','["sample"]','["edited"]');
 assert result#>>'{identity,field}'='edited' and result#>>'{knowledge,untouched}'='false';
 result:=pg_temp.write_knowledge_field(false,'blank','[null]','[0]');
 assert result#>>'{knowledge,blank}'='0';
 begin
  perform pg_temp.write_knowledge_field(false,'salary','[{"min":10}]','[{"min":30}]');
  raise exception 'Stale edit accepted';
 exception when serialization_failure then null;
 end;
 assert not has_function_privilege('anon','public.save_knowledge_field(boolean,text,jsonb,jsonb)','execute');
end $$;
set local role authenticated;
do $$ begin
 begin
  perform public.save_knowledge_field(false,'test','[]','[1]');
  raise exception 'Non-owner write accepted';
 exception when insufficient_privilege then null;
 end;
end $$;
rollback;
