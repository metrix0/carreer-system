create or replace function private.project_cv_editor()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  k jsonb;
  profile jsonb;
begin
  profile := private.project_cv_profile() - array['spanish','skills'];
  select decrypted_secret::jsonb into strict k from vault.decrypted_secrets
    where name = 'career_radar_candidate_answers';

  -- Render only current canonical Knowledge; archived CV snapshots are provenance.
  return profile || jsonb_strip_nulls(jsonb_build_object(
    'headline', private.cv_text(k#>'{background,headline}'),
    'phone', private.cv_text(k#>'{contact,phone}'),
    'email', private.cv_text(k#>'{contact,recruitment_email}'),
    'average', case when jsonb_typeof(k#>'{education,average_self_reported_out_of_10}') = 'number'
      then k#>>'{education,average_self_reported_out_of_10}' end,
    'groups', jsonb_build_object(
      'frontend', private.cv_strings(k#>'{skills,frontend}'),
      'backend', private.cv_strings(k#>'{skills,backend}'),
      'databases', private.cv_strings(k#>'{skills,databases}'),
      'programming', private.cv_strings(k#>'{skills,programming_languages}'),
      'tools', private.cv_strings(k#>'{skills,tools_and_infrastructure}') || private.cv_strings(k#>'{skills,integrations}'),
      'ai', private.cv_strings(k#>'{skills,ai_and_llms}')
    ),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', private.cv_text(item->'name'),
        'description', private.cv_text(item->'description'),
        'url', private.cv_text(item->'url'),
        'stack', private.cv_strings(item->'stack'),
        'responsibilities', private.cv_strings(item->'responsibilities') || CASE WHEN jsonb_typeof(item#>'{metrics,current_candidate_confirmed}')='string' THEN jsonb_build_array(item#>'{metrics,current_candidate_confirmed}') ELSE '[]'::jsonb END
      ) order by pos)
      from jsonb_array_elements(case when jsonb_typeof(k->'projects') = 'array'
        then k->'projects' else '[]'::jsonb end) with ordinality as projects(item,pos)
      where jsonb_typeof(item) = 'object'
    ), '[]'::jsonb)
  ));
end $$;

-- Canonical CV source: return only relevant Knowledge sections, not identity,
-- financial details, job preferences, raw historical documents or application answers.
create function private.cv_source_payload(k jsonb, modified timestamptz)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'updated_at', modified,
    'revision', encode(sha256(convert_to(k::text,'UTF8')),'hex'),
    'source', coalesce((
      select jsonb_object_agg(key,value) from jsonb_each(k)
      where key in ('candidate','contact','location','background','education','education_history',
                    'employment_history','projects','skills','languages','cv_usage')
    ),'{}'::jsonb)
  )
$$;
revoke all on function private.cv_source_payload(jsonb,timestamptz) from public,anon,authenticated,service_role;

create function private.read_cv_source()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare k jsonb; modified timestamptz;
begin
  if auth.uid() is null or private.is_owner() is not true then
    raise exception 'Workspace owner required' using errcode='42501';
  end if;
  select decrypted_secret::jsonb,updated_at into strict k,modified
    from vault.decrypted_secrets where name='career_radar_candidate_answers';
  return private.cv_source_payload(k,modified);
end $$;
revoke all on function private.read_cv_source() from public,anon,authenticated,service_role;
grant execute on function private.read_cv_source() to authenticated;
create function public.get_cv_source()
returns jsonb language sql stable security invoker set search_path='' as $$
  select private.read_cv_source()
$$;
revoke all on function public.get_cv_source() from public,anon;
grant execute on function public.get_cv_source() to authenticated;

create function private.write_cv_source(p_expected text,p_changes jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare k jsonb; sid uuid; revision text; change record;
begin
  if auth.uid() is null or private.is_owner() is not true then
    raise exception 'Workspace owner required' using errcode='42501';
  end if;
  if p_expected is null or p_expected !~ '^[0-9a-f]{64}$' or
      jsonb_typeof(p_changes) is distinct from 'object' or octet_length(p_changes::text)>1000000 then
    raise exception 'Invalid CV source update' using errcode='22023';
  end if;
  for change in select key,value from jsonb_each(p_changes) loop
    if change.key not in ('candidate','contact','background','education','education_history',
                         'employment_history','projects','skills','languages','cv_usage') or
      jsonb_typeof(change.value) is distinct from (case
        when change.key='candidate' then 'string'
        when change.key in ('education_history','employment_history','projects') then 'array'
        else 'object' end) then
      raise exception 'Invalid CV source field' using errcode='22023';
    end if;
  end loop;
  select id into strict sid from vault.secrets where name='career_radar_candidate_answers';
  perform vault.update_secret(sid);
  select decrypted_secret::jsonb into strict k from vault.decrypted_secrets where id=sid;
  revision:=encode(sha256(convert_to(k::text,'UTF8')),'hex');
  if revision is distinct from p_expected then
    raise exception 'Knowledge changed. Reload before saving.' using errcode='40001';
  end if;
  if k ? 'cv_overrides' and k->'cv_overrides'<>'{}'::jsonb then
    raise exception 'Legacy CV text needs reconciliation' using errcode='40001';
  end if;
  if p_changes<>'{}'::jsonb then
    perform vault.update_secret(sid,((k || p_changes)-'cv_overrides')::text);
  end if;
  return private.read_cv_source();
end $$;
revoke all on function private.write_cv_source(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function private.write_cv_source(text,jsonb) to authenticated;
create function public.save_cv_source(p_expected text,p_changes jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select private.write_cv_source(p_expected,p_changes)
$$;
revoke all on function public.save_cv_source(text,jsonb) from public,anon;
grant execute on function public.save_cv_source(text,jsonb) to authenticated;

-- Old clients cannot create another competing CV profile.
create or replace function public.save_cv_knowledge(p_expected jsonb,p_overrides jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  raise exception 'Reload the CV editor to save directly to Knowledge' using errcode='40001';
end $$;

create or replace function private.read_cv_editor_languages()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or private.is_owner() is not true then
    raise exception 'Workspace owner required' using errcode='42501';
  end if;
  return private.project_cv_editor();
end $$;

create or replace function private.read_cv_knowledge()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or private.is_owner() is not true then
    raise exception 'Workspace owner required' using errcode='42501';
  end if;
  return private.project_cv_editor() || jsonb_build_object('cv_override_expected','[]'::jsonb);
end $$;
