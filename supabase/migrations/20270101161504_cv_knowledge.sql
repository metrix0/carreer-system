-- Saved CV-only text lives in the encrypted canonical Knowledge document.
-- Reuse the same authorization and compare-and-swap mechanism as Knowledge edits.
create function private.read_cv_knowledge()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare profile jsonb; k jsonb;
begin
  if auth.uid() is null or private.is_owner() is not true then
    raise exception 'Workspace owner required' using errcode='42501';
  end if;
  profile := private.read_cv_editor_languages();
  select decrypted_secret::jsonb into strict k from vault.decrypted_secrets
    where name='career_radar_candidate_answers';
  return profile || jsonb_build_object('cv_override_expected',
    case when k ? 'cv_overrides' then jsonb_build_array(k->'cv_overrides') else '[]'::jsonb end);
end $$;
revoke all on function private.read_cv_knowledge() from public,anon;
grant execute on function private.read_cv_knowledge() to authenticated;

create function public.get_cv_knowledge()
returns jsonb language sql stable security invoker set search_path='' as $$
  select private.read_cv_knowledge()
$$;
revoke all on function public.get_cv_knowledge() from public,anon;
grant execute on function public.get_cv_knowledge() to authenticated;

create function public.save_cv_knowledge(p_expected jsonb,p_overrides jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  if jsonb_typeof(p_overrides) is distinct from 'object' or octet_length(p_overrides::text)>250000 then
    raise exception 'Invalid CV overrides' using errcode='22023';
  end if;
  perform private.write_knowledge_field(false,'cv_overrides',p_expected,jsonb_build_array(p_overrides));
  return private.read_cv_knowledge();
end $$;
revoke all on function public.save_cv_knowledge(jsonb,jsonb) from public,anon;
grant execute on function public.save_cv_knowledge(jsonb,jsonb) to authenticated;
