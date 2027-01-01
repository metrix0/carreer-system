-- Knowledge owns the contents and order. Numeric caps are the only array selection.
CREATE OR REPLACE FUNCTION private.cv_publication_limit(v jsonb)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path='' AS $$
  select case when jsonb_typeof(v)='number' and v#>>'{}' ~ '^[0-9]{1,4}$'
    then least((v#>>'{}')::integer,1000) else 0 end
$$;
REVOKE ALL ON FUNCTION private.cv_publication_limit(jsonb) FROM public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.cv_visible_rows(k jsonb, section text)
RETURNS TABLE(item jsonb,pos bigint) LANGUAGE sql IMMUTABLE SET search_path='' AS $$
  select candidate.item,candidate.pos
  from jsonb_array_elements(case when jsonb_typeof(k->section)='array' then k->section else '[]'::jsonb end)
    with ordinality as candidate(item,pos)
  where jsonb_typeof(candidate.item)='object'
    and candidate.pos <= private.cv_publication_limit(k#>array['cv_usage','limits','cv',section])
  order by candidate.pos
$$;

CREATE OR REPLACE FUNCTION private.cv_visible_skill_groups(k jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path='' AS $$
  with categories(key,label,pos) as (values
    ('frontend','Frontend',1),('backend','Backend & APIs',2),('databases','Data',3),
    ('ai_and_llms','AI & LLMs',4),('programming_languages','Programming languages',5),
    ('tools_and_infrastructure','Tools & infrastructure',6),('integrations','Integrations',7),
    ('additional_recorded_experience','Additional skills',8)
  ), selected as (
    select c.label,c.pos,coalesce((
      select jsonb_agg(s.item order by s.pos)
      from jsonb_array_elements(case when jsonb_typeof(k#>array['skills',c.key])='array' then k#>array['skills',c.key] else '[]'::jsonb end)
        with ordinality s(item,pos)
      where s.pos <= private.cv_publication_limit(k#>array['cv_usage','limits','cv','skills',c.key])
        and jsonb_typeof(s.item)='string' and nullif(btrim(s.item#>>'{}'),'') is not null
    ),'[]'::jsonb) items from categories c
  )
  select coalesce(jsonb_agg(jsonb_build_object('label',label,'items',items) order by pos) filter(where jsonb_array_length(items)>0),'[]'::jsonb) from selected
$$;

-- One-time transformation of the live canonical document, preserving all rows and skills.
-- The old English display order is promoted to Knowledge; all omitted records follow it.
DO $migration$
DECLARE
  sid uuid; k jsonb; old jsonb; section text; cat text; sorted jsonb; n integer;
  row_caps jsonb := '{}'::jsonb; skill_caps jsonb := '{}'::jsonb; translations jsonb; website_caps jsonb;
BEGIN
  SELECT id INTO STRICT sid FROM vault.secrets WHERE name='career_radar_candidate_answers';
  PERFORM vault.update_secret(sid);
  SELECT decrypted_secret::jsonb INTO STRICT k FROM vault.decrypted_secrets WHERE id=sid;
  old:=coalesce(k->'cv_usage','{}'::jsonb);
  IF old ? 'limits' THEN RETURN; END IF;
  FOR section IN SELECT unnest(array['employment_history','education_history','projects']) LOOP
    WITH input AS (
      SELECT item,pos,coalesce(nullif(item->>'cv_id',''),section||':'||(pos-1)) old_id
      FROM jsonb_array_elements(case when jsonb_typeof(k->section)='array' then k->section else '[]'::jsonb end) WITH ORDINALITY r(item,pos)
    ), chosen AS (
      SELECT value, min(pos) pos
      FROM jsonb_array_elements_text(case when jsonb_typeof(old#>array['en','row_order',section])='array' then old#>array['en','row_order',section] else '[]'::jsonb end) WITH ORDINALITY t(value,pos)
      GROUP BY value
    )
    SELECT coalesce(jsonb_agg(item-'cv_id' ORDER BY chosen.pos NULLS LAST,input.pos),'[]'::jsonb),
      CASE WHEN jsonb_typeof(old#>array['en','row_order',section])='array' THEN count(chosen.pos)::integer ELSE count(*)::integer END
    INTO sorted,n FROM input LEFT JOIN chosen ON chosen.value=input.old_id;
    k:=jsonb_set(k,array[section],sorted,true);
    row_caps:=jsonb_set(row_caps,array[section],to_jsonb(n),true);
  END LOOP;
  FOR cat IN SELECT unnest(array['frontend','backend','databases','ai_and_llms','programming_languages','tools_and_infrastructure','integrations','additional_recorded_experience']) LOOP
    WITH input AS (
      SELECT item,pos FROM jsonb_array_elements(case when jsonb_typeof(k#>array['skills',cat])='array' then k#>array['skills',cat] else '[]'::jsonb end) WITH ORDINALITY s(item,pos)
    ), chosen AS (
      SELECT ref->>'value' value, min(gr.pos*100000+rr.pos) priority
      FROM jsonb_array_elements(case when jsonb_typeof(old#>'{en,skill_groups}')='array' then old#>'{en,skill_groups}' else '[]'::jsonb end) WITH ORDINALITY gr(g,pos)
      CROSS JOIN LATERAL jsonb_array_elements(coalesce(g->'refs','[]'::jsonb)) WITH ORDINALITY rr(ref,pos)
      WHERE ref->>'key'=cat GROUP BY ref->>'value'
    )
    SELECT coalesce(jsonb_agg(item ORDER BY chosen.priority NULLS LAST,input.pos),'[]'::jsonb),
      CASE WHEN jsonb_typeof(old#>'{en,skill_groups}')='array' THEN count(chosen.priority)::integer ELSE count(*)::integer END
    INTO sorted,n FROM input LEFT JOIN chosen ON chosen.value=input.item#>>'{}';
    IF k#>array['skills',cat] IS NOT NULL THEN k:=jsonb_set(k,array['skills',cat],sorted,true); END IF;
    skill_caps:=jsonb_set(skill_caps,array[cat],to_jsonb(n),true);
  END LOOP;
  SELECT coalesce(jsonb_object_agg(l.key,coalesce((SELECT jsonb_object_agg(t.value->>'hash',t.value->'value' order by t.key)
    FROM jsonb_each(l.value) t WHERE t.value->>'hash' ~ '^[0-9a-f]{1,8}$' AND t.value ? 'value'),'{}'::jsonb)),'{}'::jsonb)
  INTO translations FROM jsonb_each(coalesce(old->'translations','{}'::jsonb)) l;
  website_caps:=jsonb_build_object('employment_history',least(4,(row_caps->>'employment_history')::integer),
    'education_history',(row_caps->>'education_history')::integer,'projects',1,'skills',skill_caps);
  k:=jsonb_set(k,'{cv_usage}',jsonb_build_object(
    'limits',jsonb_build_object('cv',row_caps||jsonb_build_object('skills',skill_caps),'website',website_caps),
    'translations',translations,'show_grade',not(coalesce(old#>'{en,hidden}','[]'::jsonb)?'education.average_self_reported_out_of_10')
  ),true);
  PERFORM vault.update_secret(sid,k::text);
END $migration$;

CREATE OR REPLACE FUNCTION private.project_cv_editor()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      and k#>'{cv_usage,show_grade}'='true'::jsonb
      then k#>>'{education,average_self_reported_out_of_10}' end,
    'skill_groups', private.cv_visible_skill_groups(k),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', private.cv_text(item->'name'),
        'description', private.cv_text(item->'description'),
        'url', private.cv_text(item->'url'),
        'stack', private.cv_strings(item->'stack'),
        'responsibilities', private.cv_strings(item->'responsibilities') || CASE WHEN jsonb_typeof(item#>'{metrics,current_candidate_confirmed}')='string' THEN jsonb_build_array(item#>'{metrics,current_candidate_confirmed}') ELSE '[]'::jsonb END
      ) order by pos)
      from private.cv_visible_rows(k,'projects') as projects
    ), '[]'::jsonb)
  ));
end $function$;

CREATE OR REPLACE FUNCTION private.project_cv_profile()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        'role', private.cv_text(item->'role'),
        'employer', private.cv_text(item->'employer'),
        'period', private.cv_text(item->'period'),
        'responsibilities', private.cv_strings(item->'responsibilities')
      ) order by pos)
      from private.cv_visible_rows(k,'employment_history') as jobs
    ), '[]'::jsonb),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', private.cv_text(item->'name'),
        'description', private.cv_text(item->'description'),
        'stack', private.cv_strings(item->'stack')
      ) order by pos)
      from private.cv_visible_rows(k,'projects') as projects
    ), '[]'::jsonb),
    'education', coalesce((
      select jsonb_agg(jsonb_build_object(
        'course', private.cv_text(item->'course'),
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
      when private.cv_text(k#>'{languages,english}') ~* '^fluent english' then 'Fluent'
      else private.cv_text(k#>'{languages,english}') end,
    'spanish', private.cv_text(k#>'{languages,spanish}')
  ));
end $function$;

-- CV has no independent persistent content editor. Existing public RPC stays available for
-- old clients, but cannot reintroduce references or bypass the Knowledge editor.
CREATE OR REPLACE FUNCTION private.write_cv_source(p_expected text,p_changes jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF auth.uid() IS NULL OR private.is_owner() IS NOT TRUE THEN
    RAISE EXCEPTION 'Workspace owner required' USING ERRCODE='42501';
  END IF;
  IF p_changes IS DISTINCT FROM '{}'::jsonb THEN
    RAISE EXCEPTION 'Edit content and order in Knowledge' USING ERRCODE='22023';
  END IF;
  RETURN private.read_cv_source();
END;
$$;
