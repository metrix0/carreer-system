-- Dedicated editor projection. Keep the automation API and its contact exclusions unchanged.
create function private.read_cv_editor()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  k jsonb;
  profile jsonb;
  doc text;
  headline text;
  intro text;
begin
  if auth.uid() is null or private.is_owner() is not true then
    raise exception 'Workspace owner required' using errcode = '42501';
  end if;

  profile := private.read_cv_profile() - array['english','spanish','skills','summary'];
  select decrypted_secret::jsonb into strict k from vault.decrypted_secrets
    where name = 'career_radar_candidate_answers';

  -- Extract only the title line and delimited summary from the saved English CV.
  -- No raw source text, historic contacts or free-form language notes leave Vault.
  doc := k#>>'{source_documents,cv_en,text}';
  headline := btrim(split_part(replace(doc, E'\r', ''), E'\n', 2));
  intro := btrim(regexp_replace(substring(doc from 'SUMMARY(.+?)TECH STACK'), '[[:space:]]+', ' ', 'g'));

  return profile || jsonb_strip_nulls(jsonb_build_object(
    'headline', case when length(headline) between 1 and 160 and headline like '%|%'
      and headline not like '%@%' then headline end,
    'summary', case when length(intro) between 1 and 1200 and intro not like '%@%' then intro end,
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
        'responsibilities', private.cv_strings(item->'responsibilities')
      ) order by pos)
      from jsonb_array_elements(case when jsonb_typeof(k->'projects') = 'array'
        then k->'projects' else '[]'::jsonb end) with ordinality as projects(item,pos)
      where jsonb_typeof(item) = 'object'
    ), '[]'::jsonb)
  ));
end $$;

revoke all on function private.read_cv_editor() from public, anon;
grant execute on function private.read_cv_editor() to authenticated;

create function public.get_cv_editor()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.read_cv_editor()
$$;
revoke all on function public.get_cv_editor() from public, anon;
grant execute on function public.get_cv_editor() to authenticated;
