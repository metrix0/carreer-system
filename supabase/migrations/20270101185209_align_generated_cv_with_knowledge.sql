-- Use the English editor's saved presentation for application CV generation.
-- Canonical Knowledge keeps every fact and project available for matching.
create function private.cv_visible_rows(k jsonb, section text)
returns table (item jsonb, pos bigint) language sql immutable security invoker set search_path='' as $$
  with settings as (select k#>array['cv_usage','en','row_order',section] as ordering)
  select candidate.item, coalesce(selected.pos, candidate.pos)
  from settings
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(k->section)='array' then k->section else '[]'::jsonb end
  ) with ordinality as candidate(item,pos)
  left join lateral (
    select saved.pos
    from jsonb_array_elements_text(
      case when jsonb_typeof(settings.ordering)='array' then settings.ordering else '[]'::jsonb end
    ) with ordinality as saved(ref,pos)
    where saved.ref=coalesce(private.cv_text(candidate.item->'cv_id'),section||':'||(candidate.pos-1))
    order by saved.pos limit 1
  ) selected on true
  where jsonb_typeof(candidate.item)='object'
    and (jsonb_typeof(settings.ordering) is distinct from 'array' or selected.pos is not null)
$$;

create function private.cv_visible_skill_groups(k jsonb)
returns jsonb language sql immutable security invoker set search_path='' as $$
  with settings as (select k#>'{cv_usage,en,skill_groups}' as saved)
  select case when jsonb_typeof(settings.saved)='array' then coalesce((
    select jsonb_agg(jsonb_build_object('label',coalesce(private.cv_text(chosen_group.value->'label'),''),
      'items', coalesce((
        select jsonb_agg(private.cv_text(ref.value->'value') order by ref.pos)
        from jsonb_array_elements(
          case when jsonb_typeof(chosen_group.value->'refs')='array' then chosen_group.value->'refs' else '[]'::jsonb end
        ) with ordinality ref(value,pos)
        where ref.value->>'key' in ('frontend','backend','databases','programming_languages',
          'tools_and_infrastructure','integrations','ai_and_llms','additional_recorded_experience')
          and private.cv_text(ref.value->'value') is not null
          and (k#>array['skills',ref.value->>'key']) @> jsonb_build_array(private.cv_text(ref.value->'value'))
      ),'[]'::jsonb)) order by chosen_group.pos)
    from jsonb_array_elements(settings.saved) with ordinality chosen_group(value,pos)
  ),'[]'::jsonb) else jsonb_build_array(
    jsonb_build_object('label','Frontend','items',private.cv_strings(k#>'{skills,frontend}')),
    jsonb_build_object('label','Backend','items',private.cv_strings(k#>'{skills,backend}')),
    jsonb_build_object('label','Databases','items',private.cv_strings(k#>'{skills,databases}')),
    jsonb_build_object('label','Programming','items',private.cv_strings(k#>'{skills,programming_languages}')),
    jsonb_build_object('label','DevOps & tools','items',
      private.cv_strings(k#>'{skills,tools_and_infrastructure}')||private.cv_strings(k#>'{skills,integrations}')),
    jsonb_build_object('label','AI & LLMs','items',private.cv_strings(k#>'{skills,ai_and_llms}'))
  ) end from settings
$$;
revoke all on function private.cv_visible_rows(jsonb,text), private.cv_visible_skill_groups(jsonb)
  from public,anon,authenticated,service_role;

create or replace function private.project_cv_profile()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  k jsonb;
  modified timestamptz;
begin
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
        'role', private.cv_text(coalesce(item->'role_en',item->'role')),
        'employer', private.cv_text(item->'employer'),
        'period', private.cv_text(item->'period'),
        'responsibilities', private.cv_strings(coalesce(item->'responsibilities_en',item->'responsibilities'))
      ) order by pos)
      from private.cv_visible_rows(k,'employment_history') as jobs
    ), '[]'::jsonb),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', private.cv_text(item->'name'),
        'description', private.cv_text(coalesce(item->'description_en',item->'description')),
        'stack', private.cv_strings(item->'stack')
      ) order by pos)
      from private.cv_visible_rows(k,'projects') as projects
    ), '[]'::jsonb),
    'education', coalesce((
      select jsonb_agg(jsonb_build_object(
        'course', private.cv_text(coalesce(item->'course_en',item->'course')),
        'institution', private.cv_text(item->'institution'),
        'period', private.cv_text(item->'period')
      ) order by pos)
      from private.cv_visible_rows(k,'education_history') as schools
    ), '[]'::jsonb),
    'skills', coalesce((
      select jsonb_agg(skill.value order by section.pos,skill.pos)
      from jsonb_array_elements(private.cv_visible_skill_groups(k)) with ordinality section(value,pos)
      cross join lateral jsonb_array_elements(section.value->'items') with ordinality skill(value,pos)
    ),'[]'::jsonb),
    'english', case
      when coalesce(k#>'{cv_usage,en,hidden}','[]'::jsonb) ? 'languages.english' then null
      when private.cv_text(k#>'{languages,english}') ~* '^fluent english' then 'Fluent'
      else private.cv_text(k#>'{languages,english}') end,
    'spanish', private.cv_text(k#>'{languages,spanish}')
  ));
end $$;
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
      and not (coalesce(k#>'{cv_usage,en,hidden}','[]'::jsonb) ? 'education.average_self_reported_out_of_10')
      then k#>>'{education,average_self_reported_out_of_10}' end,
    'skill_groups', private.cv_visible_skill_groups(k),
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
        'description', private.cv_text(coalesce(item->'description_en',item->'description')),
        'url', private.cv_text(item->'url'),
        'stack', private.cv_strings(item->'stack'),
        'responsibilities', private.cv_strings(item->'responsibilities') || CASE WHEN jsonb_typeof(item#>'{metrics,current_candidate_confirmed}')='string' THEN jsonb_build_array(item#>'{metrics,current_candidate_confirmed}') ELSE '[]'::jsonb END
      ) order by pos)
      from private.cv_visible_rows(k,'projects') as projects
    ), '[]'::jsonb)
  ));
end $$;
