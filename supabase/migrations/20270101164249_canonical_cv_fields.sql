-- One canonical Knowledge record per fact. CV is a projection and editor of those records.
do $$
declare k jsonb; sid uuid;
begin
 select id into strict sid from vault.secrets where name='career_radar_candidate_answers';
 perform vault.update_secret(sid);
 select decrypted_secret::jsonb into strict k from vault.decrypted_secrets where id=sid;
 -- This migration was prepared against a record with no saved CV overrides.
 -- Refuse to discard any edits made after inspection.
 if k ? 'cv_overrides' and k->'cv_overrides' <> '{}'::jsonb then
  raise exception 'Modernize saved CV edits before removing overrides';
 end if;
 k:=k-'cv_overrides';
 if not k ? 'headline' then
  k:=jsonb_set(k,'{headline}',jsonb_build_object(
    'en',btrim(split_part(replace(k#>>'{source_documents,cv_en,text}',E'\r',''),E'\n',2)),
    'pt_br',btrim(split_part(replace(k#>>'{source_documents,cv_pt_br,text}',E'\r',''),E'\n',2))));
 end if;
 -- The existing production record received a separate, private localization
 -- backfill during this migration. Never commit candidate-specific text here.
 -- Other installations can enter localized wording in the ordinary Knowledge editor.
 perform vault.update_secret(sid,k::text);
end $$;

create function private.read_cv_canonical()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare k jsonb; stamp timestamptz; fields jsonb;
begin
 if auth.uid() is null or private.is_owner() is not true then
   raise exception 'Workspace owner required' using errcode='42501';
 end if;
 select decrypted_secret::jsonb,updated_at into strict k,stamp
 from vault.decrypted_secrets where name='career_radar_candidate_answers';
 select jsonb_object_agg(key,value) into fields from jsonb_each(k)
 where key in ('candidate','contact','location','headline','background','education','education_history','employment_history','projects','skills','languages');
 return jsonb_build_object('knowledge',fields,'revision',md5(k::text),'updated_at',stamp);
end $$;
revoke all on function private.read_cv_canonical() from public,anon;
grant execute on function private.read_cv_canonical() to authenticated;
create function public.get_cv_canonical()
returns jsonb language sql stable security invoker set search_path='' as $$
 select private.read_cv_canonical()
$$;
revoke all on function public.get_cv_canonical() from public,anon;
grant execute on function public.get_cv_canonical() to authenticated;

create function private.write_cv_canonical(p_expected text,p_changes jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare k jsonb; sid uuid; field text; item jsonb;
begin
 if auth.uid() is null or private.is_owner() is not true then
   raise exception 'Workspace owner required' using errcode='42501';
 end if;
 if jsonb_typeof(p_changes) is distinct from 'object' or octet_length(p_changes::text)>250000 then
   raise exception 'Invalid Knowledge changes' using errcode='22023';
 end if;
 for field,item in select key,value from jsonb_each(p_changes) loop
   if field not in ('candidate','contact','headline','background','education','education_history','employment_history','projects','skills','languages')
     or jsonb_typeof(item) is distinct from (case when field='candidate' then 'string'
       when field in ('education_history','employment_history','projects') then 'array' else 'object' end) then
     raise exception 'Invalid Knowledge field' using errcode='22023';
   end if;
 end loop;
 select id into strict sid from vault.secrets where name='career_radar_candidate_answers';
 perform vault.update_secret(sid);
 select decrypted_secret::jsonb into strict k from vault.decrypted_secrets where id=sid;
 if md5(k::text) is distinct from p_expected then
   raise exception 'Knowledge changed; reload' using errcode='40001';
 end if;
 perform vault.update_secret(sid,(k||p_changes)::text);
 return private.read_cv_canonical();
end $$;
revoke all on function private.write_cv_canonical(text,jsonb) from public,anon;
grant execute on function private.write_cv_canonical(text,jsonb) to authenticated;
create function public.save_cv_canonical(p_expected text,p_changes jsonb)
returns jsonb language sql security invoker set search_path='' as $$
 select private.write_cv_canonical(p_expected,p_changes)
$$;
revoke all on function public.save_cv_canonical(text,jsonb) from public,anon;
grant execute on function public.save_cv_canonical(text,jsonb) to authenticated;

-- Old open browser tabs must reload instead of writing a second source of truth.
create or replace function public.save_cv_knowledge(p_expected jsonb,p_overrides jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 raise exception 'CV moved to canonical Knowledge; reload' using errcode='40001';
end $$;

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
      from jsonb_array_elements(case when jsonb_typeof(k->'employment_history') = 'array'
        then k->'employment_history' else '[]'::jsonb end) with ordinality as jobs(item,pos)
      where jsonb_typeof(item) = 'object'
    ), '[]'::jsonb),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', private.cv_text(item->'name'),
        'description', private.cv_text(coalesce(item->'description_en',item->'description')),
        'stack', private.cv_strings(item->'stack')
      ) order by pos)
      from jsonb_array_elements(case when jsonb_typeof(k->'projects') = 'array'
        then k->'projects' else '[]'::jsonb end) with ordinality as projects(item,pos)
      where jsonb_typeof(item) = 'object'
    ), '[]'::jsonb),
    'education', coalesce((
      select jsonb_agg(jsonb_build_object(
        'course', private.cv_text(coalesce(item->'course_en',item->'course')),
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
revoke all on function private.project_cv_profile() from public,anon,authenticated,service_role;


create or replace function private.project_cv_editor()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  k jsonb;
  profile jsonb;
begin
  profile := private.project_cv_profile() - array['english','spanish','skills','summary'];
  select decrypted_secret::jsonb into strict k from vault.decrypted_secrets
    where name = 'career_radar_candidate_answers';

  return profile || jsonb_strip_nulls(jsonb_build_object(
    'headline', private.cv_text(k#>'{headline,en}'),
    'english', private.cv_text(k#>'{languages,english}'),
    'summary', private.cv_text(k#>'{background,en}'),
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
        'description', private.cv_text(coalesce(item->'description_en',item->'description')),
        'url', private.cv_text(item->'url'),
        'stack', private.cv_strings(item->'stack'),
        'responsibilities', private.cv_strings(coalesce(item->'responsibilities_en',item->'responsibilities'))
      ) order by pos)
      from jsonb_array_elements(case when jsonb_typeof(k->'projects') = 'array'
        then k->'projects' else '[]'::jsonb end) with ordinality as projects(item,pos)
      where jsonb_typeof(item) = 'object'
    ), '[]'::jsonb)
  ));
end $$;
revoke all on function private.project_cv_editor() from public,anon,authenticated,service_role;


-- Legacy read also uses Knowledge; no historical CV text overlays.
create or replace function private.read_cv_editor_languages()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare k jsonb;
begin
 if auth.uid() is null or private.is_owner() is not true then
  raise exception 'Workspace owner required' using errcode='42501';
 end if;
 select decrypted_secret::jsonb into strict k from vault.decrypted_secrets where name='career_radar_candidate_answers';
 return private.project_cv_editor() || jsonb_build_object('pt',jsonb_build_object(
   'headline',k#>'{headline,pt_br}','summary',k#>'{background,pt_br}'));
end $$;
