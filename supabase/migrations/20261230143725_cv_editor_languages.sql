-- UI-only overlay on the existing editor. No new stored profile and no change
-- to the RPCs used for automated applications or the customization service.
create function private.read_cv_editor_languages()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  base jsonb;
  pt text;
  en text;
  headline text;
  intro text;
  history text;
  schools text;
  item jsonb;
  reading text;
  heading text;
  parts text[];
  points jsonb;
  idx int;
  pos int;
  english jsonb;
begin
  if auth.uid() is null or private.is_owner() is not true then
    raise exception 'Workspace owner required' using errcode = '42501';
  end if;
  base := private.read_cv_editor();
  english := jsonb_build_object('education', base->'education', 'experience', base->'experience', 'projects', base->'projects');
  select replace(private.cv_text(k#>'{source_documents,cv_pt_br,text}'), E'\r',''),
         replace(private.cv_text(k#>'{source_documents,cv_en,text}'), E'\r','')
  into strict pt, en from (
    select decrypted_secret::jsonb k from vault.decrypted_secrets where name='career_radar_candidate_answers'
  ) source;

  headline := btrim(split_part(pt, E'\n', 2));
  intro := btrim(regexp_replace(substring(pt from 'RESUMO(.+?)TECH STACK'), '[[:space:]]+', ' ', 'g'));

  -- The structured records are in Portuguese. Only overlay recognized English
  -- fields from the saved CV. Never return either document or its contact block.
  history := substring(en from 'EXPERIENCE AND PROJECTS[[:space:]]+(.+?)[[:space:]]+More projects in ');
  if history is not null and length(history) <= 16000 then
    foreach reading in array regexp_split_to_array(history, E'\\n(?=[0-9]{4}(?: until now|[–-][0-9]{4}) [–—]|[^•\\n]{1,48} [–—] [^\\n]+(?:\\n•|$))') loop
      heading := btrim(split_part(reading, E'\n', 1));
      if reading like '%@%' or length(heading) > 180 then continue; end if;
      parts := regexp_split_to_array(heading, ' [–—] *');
      if cardinality(parts) < 2 then continue; end if;
      select coalesce(jsonb_agg(line order by ord),'[]'::jsonb) into points
      from (
        select btrim(regexp_replace(v,'[[:space:]]+',' ','g')) line, ord
        from regexp_split_to_table(substr(reading,length(heading)+2),'•') with ordinality as lines(v,ord)
      ) cleaned where length(line) between 1 and 600;

      if parts[1] ~ '^[0-9]{4}( until now|[–-][0-9]{4})$' then
        select min(n)-1 into idx from jsonb_array_elements(base->'experience') with ordinality j(v,n)
          where regexp_replace(v->>'period','[^0-9]','','g') = regexp_replace(parts[1],'[^0-9]','','g')
          having count(*)=1;
        if idx is null then continue; end if;
        item := base->'experience'->idx;
        english := jsonb_set(english,array['experience',idx::text],item || jsonb_build_object(
          'role',parts[2], 'period',parts[1], 'employer',coalesce(parts[3],''),
          'responsibilities',case when jsonb_array_length(points)>0 then points else item->'responsibilities' end));
      else
        select min(n)-1 into idx from jsonb_array_elements(base->'projects') with ordinality j(v,n)
          where starts_with(lower(parts[1]),lower(v->>'name')) and length(v->>'name')>0 having count(*)=1;
        if idx is null then continue; end if;
        item := base->'projects'->idx;
        english := jsonb_set(english,array['projects',idx::text],item || jsonb_build_object(
          'description',parts[2],
          'responsibilities',case when jsonb_array_length(points)>0 then points else item->'responsibilities' end));
      end if;
    end loop;
  end if;

  -- Match the right-hand education column by the degree's date range.
  select string_agg(btrim(substring(l from ' {6,}([^ ].*)$')), ' ' order by ord)
    into schools from regexp_split_to_table(substring(en from 'TECH STACK +EDUCATION(.+?)EXPERIENCE AND PROJECTS'), E'\n')
      with ordinality as lines(l,ord);
  for item, pos in select v,n-1 from jsonb_array_elements(base->'education') with ordinality e(v,n) loop
    heading := replace(item->>'period','–','-');
    if heading ~ '^[0-9]{4}-[0-9]{4}$' and strpos(schools,heading || ' – ') > 0 then
      reading := split_part(split_part(schools,heading || ' – ',2),',',1);
      if length(reading) between 2 and 100 and reading !~ '[@0-9]' then
        english := jsonb_set(english,array['education',pos::text,'course'],to_jsonb(reading));
      end if;
    end if;
  end loop;

  return base || jsonb_build_object(
    'en', english,
    'pt', jsonb_strip_nulls(jsonb_build_object(
      'headline',case when length(headline) between 1 and 160 and headline like '%|%' and headline not like '%@%' then headline end,
      'summary',case when length(intro) between 1 and 1200 and intro not like '%@%' then intro end
    )));
end $$;

revoke all on function private.read_cv_editor_languages() from public, anon;
grant execute on function private.read_cv_editor_languages() to authenticated;
create function public.get_cv_editor_languages()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.read_cv_editor_languages()
$$;
revoke all on function public.get_cv_editor_languages() from public, anon;
grant execute on function public.get_cv_editor_languages() to authenticated;
