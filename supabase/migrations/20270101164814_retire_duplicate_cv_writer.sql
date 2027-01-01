-- Retire the superseded intermediate writer. Reloading opens the canonical reference-based editor.
create or replace function private.write_cv_canonical(p_expected text,p_changes jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or private.is_owner() is not true then
   raise exception 'Workspace owner required' using errcode='42501';
 end if;
 raise exception 'Reload the CV editor to save directly to Knowledge' using errcode='40001';
end $$;
create or replace function public.save_cv_canonical(p_expected text,p_changes jsonb)
returns jsonb language sql security invoker set search_path='' as $$
 select private.write_cv_canonical(p_expected,p_changes)
$$;

-- Remove only the redundant legacy headline once both language values are preserved.
do $$
declare sid uuid; k jsonb;
begin
 select id into strict sid from vault.secrets where name='career_radar_candidate_answers';
 perform vault.update_secret(sid);
 select decrypted_secret::jsonb into strict k from vault.decrypted_secrets where id=sid;
 if k ? 'headline' and k#>'{headline,en}'=k#>'{background,headline}'
   and k#>'{headline,pt_br}' is not distinct from k#>'{cv_usage,translations,pt,background.headline,value}' then
  perform vault.update_secret(sid,(k-'headline')::text);
 end if;
end $$;
