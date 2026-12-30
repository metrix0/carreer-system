-- Only the verified owner may change one named field in one of the two existing documents.
-- An empty expected array means absent. [null] represents an explicitly stored null.
create function private.write_knowledge_field(
 p_identity boolean, p_key text, p_expected jsonb, p_replacement jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 secret_id uuid;
 doc jsonb;
 actual jsonb;
begin
 if auth.uid() is null or not private.is_owner() then
  raise exception 'Owner access required' using errcode='42501';
 end if;
 if p_identity is null or nullif(btrim(p_key),'') is null or
    jsonb_typeof(p_replacement) is distinct from 'array' or jsonb_array_length(p_replacement)<>1 then
  raise exception 'Invalid knowledge field' using errcode='22023';
 end if;
 select id into strict secret_id from vault.secrets
 where name=case when p_identity then 'career_radar_candidate_identity' else 'career_radar_candidate_answers' end;
 -- Vault owns the row. Lock via its setter, then compare the freshly decrypted field.
 perform vault.update_secret(secret_id);
 select decrypted_secret::jsonb into strict doc from vault.decrypted_secrets where id=secret_id;
 if jsonb_typeof(doc) is distinct from 'object' then
  raise exception 'Unexpected knowledge format' using errcode='22023';
 end if;
 actual:=case when doc ? p_key then jsonb_build_array(doc->p_key) else '[]'::jsonb end;
 if actual is distinct from p_expected then
  raise exception 'Field changed. Reload before saving.' using errcode='40001';
 end if;
 perform vault.update_secret(secret_id,jsonb_set(doc,array[p_key],p_replacement->0,true)::text);
 return private.read_candidate_knowledge();
end $$;
revoke all on function private.write_knowledge_field(boolean,text,jsonb,jsonb) from public,anon;
grant execute on function private.write_knowledge_field(boolean,text,jsonb,jsonb) to authenticated;

create function public.save_knowledge_field(
 p_identity boolean, p_key text, p_expected jsonb, p_replacement jsonb
) returns jsonb language sql security invoker set search_path='' as $$
 select private.write_knowledge_field(p_identity,p_key,p_expected,p_replacement)
$$;
revoke all on function public.save_knowledge_field(boolean,text,jsonb,jsonb) from public,anon;
grant execute on function public.save_knowledge_field(boolean,text,jsonb,jsonb) to authenticated;
