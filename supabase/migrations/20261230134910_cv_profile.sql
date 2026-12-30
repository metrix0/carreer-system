-- Requires the existing owner gate and authenticated USAGE on private.
-- Only scalar text and explicit string lists may cross the Vault boundary.
create function private.cv_text(value jsonb)
returns text language sql immutable strict security invoker set search_path = '' as $$
  select case when jsonb_typeof(value) = 'string' then nullif(btrim(value #>> '{}'), '') end
$$;

create function private.cv_strings(value jsonb)
returns jsonb language sql immutable security invoker set search_path = '' as $$
  select case when jsonb_typeof(value) = 'array'
    then jsonb_path_query_array(value, 'strict $[*] ? (@.type() == "string")')
    else '[]'::jsonb end
$$;

revoke all on function private.cv_text(jsonb), private.cv_strings(jsonb) from public, anon, authenticated;

create function private.read_cv_profile()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  k jsonb;
  modified timestamptz;
begin
  if auth.uid() is null or private.is_owner() is not true then
    raise exception 'Workspace owner required' using errcode = '42501';
  end if;

  select decrypted_secret::jsonb, updated_at into k, modified
  from vault.decrypted_secrets where name = 'career_radar_candidate_answers';

  if jsonb_typeof(k) is distinct from 'object' then
    raise exception 'Candidate Knowledge unavailable' using errcode = 'P0002';
  end if;

  return jsonb_strip_nulls(jsonb_build_object(
    'version', 1,
    'updated_at', modified,
    'name', private.cv_text(k->'candidate'),
    'summary', private.cv_text(k#>'{background,en}'),
    'city', private.cv_text(k#>'{location,city}'),
    'country', private.cv_text(k#>'{location,country}'),
    'portfolio', private.cv_text(k#>'{contact,portfolio}'),
    'linkedin', private.cv_text(k#>'{contact,linkedin}'),
    'github', private.cv_text(k#>'{contact,github}'),
    'experience', coalesce((
      select jsonb_agg(jsonb_build_object(
        'role', private.cv_text(item->'role'),
        'employer', private.cv_text(item->'employer'),
        'period', private.cv_text(item->'period'),
        'responsibilities', private.cv_strings(item->'responsibilities')
      ) order by pos)
      from jsonb_array_elements(case when jsonb_typeof(k->'employment_history') = 'array'
        then k->'employment_history' else '[]'::jsonb end) with ordinality as jobs(item,pos)
      where jsonb_typeof(item) = 'object'
    ), '[]'::jsonb),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', private.cv_text(item->'name'),
        'description', private.cv_text(item->'description'),
        'stack', private.cv_strings(item->'stack')
      ) order by pos)
      from jsonb_array_elements(case when jsonb_typeof(k->'projects') = 'array'
        then k->'projects' else '[]'::jsonb end) with ordinality as projects(item,pos)
      where jsonb_typeof(item) = 'object'
    ), '[]'::jsonb),
    'education', coalesce((
      select jsonb_agg(jsonb_build_object(
        'course', private.cv_text(item->'course'),
        'institution', private.cv_text(item->'institution'),
        'period', private.cv_text(item->'period')
      ) order by pos)
      from jsonb_array_elements(case when jsonb_typeof(k->'education_history') = 'array'
        then k->'education_history' else '[]'::jsonb end) with ordinality as schools(item,pos)
      where jsonb_typeof(item) = 'object'
    ), '[]'::jsonb),
    'skills', private.cv_strings(k#>'{skills,programming_languages}')
      || private.cv_strings(k#>'{skills,frontend}')
      || private.cv_strings(k#>'{skills,backend}')
      || private.cv_strings(k#>'{skills,databases}')
      || private.cv_strings(k#>'{skills,tools_and_infrastructure}')
      || private.cv_strings(k#>'{skills,ai_and_llms}'),
    'english', private.cv_text(k#>'{languages,english}'),
    'spanish', private.cv_text(k#>'{languages,spanish}')
  ));
end $$;

revoke all on function private.read_cv_profile() from public, anon;
grant execute on function private.read_cv_profile() to authenticated;

create function public.get_cv_profile()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.read_cv_profile()
$$;

revoke all on function public.get_cv_profile() from public, anon;
grant execute on function public.get_cv_profile() to authenticated;
