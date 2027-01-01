-- Convert the existing display data to ordered records once. No content is rewritten.
-- Fingerprints are the same UTF-16 FNV-1a used by the TypeScript publication code.
create function pg_temp.cv_fingerprint(s text) returns text language plpgsql immutable as $$
declare h bigint := 2166136261; c integer; i integer;
begin
  for i in 1..char_length(s) loop
    c:=ascii(substr(s,i,1));
    if c>65535 then
      h:=((h # (55296 + ((c-65536)/1024))::bigint)*16777619)%4294967296;
      c:=56320+((c-65536)%1024);
    end if;
    h:=((h # c::bigint)*16777619)%4294967296;
  end loop;
  return to_hex(h);
end $$;
create function pg_temp.cv_array_json(v jsonb) returns text language sql immutable as $$
  select '['||coalesce(string_agg(value::text,',' order by pos),'')||']'
  from jsonb_array_elements(v) with ordinality t(value,pos)
$$;
create function pg_temp.cv_entry_translations(t jsonb, src jsonb, dest jsonb, old_hash text) returns jsonb language plpgsql as $$
declare i integer; key text; newval jsonb;
begin
  if jsonb_typeof(dest) is distinct from 'array' or jsonb_array_length(src)<>jsonb_array_length(dest) then
    raise exception 'Translation entry count mismatch';
  end if;
  for i in 0..jsonb_array_length(src)-1 loop
    key:=pg_temp.cv_fingerprint((src->i)::text);newval:=dest->i;
    if t ? key and t->key is distinct from newval then raise exception 'Conflicting per-entry translation';end if;
    t:=jsonb_set(t,array[key],newval,true);
  end loop;
  return t-old_hash;
end $$;

do $migration$
declare
 sid uuid; k jsonb; old jsonb; fields jsonb; cats jsonb:='[]'::jsonb;
 tr jsonb; t jsonb; loc text; entry record; s jsonb; d jsonb; oldhash text;
 raw text; field text; sep text; english text; portuguese text; cat text;
 group_items jsonb; cvn integer; webn integer; translations jsonb;
 old_cv jsonb; old_editor jsonb;
begin
 select id into strict sid from vault.secrets where name='career_radar_candidate_answers';
 perform vault.update_secret(sid);
 select decrypted_secret::jsonb into strict k from vault.decrypted_secrets where id=sid;
 if jsonb_typeof(k->'skills')='array' and jsonb_typeof(k#>'{background,summary}')='array' then return;end if;
 if jsonb_typeof(k->'skills') is distinct from 'object' or jsonb_typeof(k#>'{background,en}') is distinct from 'string' or jsonb_typeof(k#>'{background,headline}') is distinct from 'string' then raise exception 'Unexpected Knowledge structure';end if;
 old:=k->'cv_usage';
 translations:=coalesce(old->'translations','{}'::jsonb);
 -- Migrate each locale from the complete string/list fingerprint to individual entries.
 for loc,t in select key,value from jsonb_each(translations) loop
   for field,sep in select * from (values ('en',E'\n'),('headline',' | ')) x(field,sep) loop
     raw:=k#>>array['background',field];oldhash:=pg_temp.cv_fingerprint(to_jsonb(raw)::text);
     s:=to_jsonb(string_to_array(raw,sep));
     if t ? oldhash then
       d:=to_jsonb(string_to_array(t->>oldhash,sep));
       t:=pg_temp.cv_entry_translations(t,s,d,oldhash);
     end if;
   end loop;
   for entry in
     select value from jsonb_array_elements(coalesce(k->'employment_history','[]'::jsonb))
     union all select value from jsonb_array_elements(coalesce(k->'projects','[]'::jsonb))
   loop
     foreach field in array array['responsibilities','stack'] loop
       s:=entry.value->field;
       if jsonb_typeof(s)='array' then
         oldhash:=pg_temp.cv_fingerprint(pg_temp.cv_array_json(s));
         if t ? oldhash then t:=pg_temp.cv_entry_translations(t,s,t->oldhash,oldhash); end if;
       end if;
     end loop;
   end loop;
   translations:=jsonb_set(translations,array[loc],t,true);
 end loop;
 fields:=k->'background';
 fields:=jsonb_set(fields-'en','{summary}',to_jsonb(string_to_array(fields->>'en',E'\n')),true);
 fields:=jsonb_set(fields,'{headline}',to_jsonb(string_to_array(fields->>'headline',' | ')),true);
 k:=jsonb_set(k,'{background}',fields);
 -- The former presentation order becomes Knowledge's actual array order.
 for cat,english,portuguese in select * from (values
  ('frontend','Frontend','Frontend'),('backend','Backend & APIs','Backend e APIs'),
  ('databases','Data','Dados'),('ai_and_llms','AI & LLMs','IA e LLMs'),
  ('programming_languages','Programming languages','Linguagens de programação'),
  ('tools_and_infrastructure','Tools & infrastructure','Ferramentas e infraestrutura'),
  ('integrations','Integrations','Integrações'),('additional_recorded_experience','Additional skills','Outras habilidades'),
  ('web_design_tools','Web design & creative tools','Design web e ferramentas criativas')
 ) x(cat,english,portuguese) loop
   if not (k->'skills' ? cat) then continue; end if;
   group_items:=k#>array['skills',cat];
   if cat='web_design_tools' then
     if (group_items-'tools')<>'{}'::jsonb then raise exception 'Unexpected web design fields';end if;
     group_items:=group_items->'tools';
   end if;
   if jsonb_typeof(group_items) is distinct from 'array' then raise exception 'Unexpected skill category'; end if;
   cvn:=private.cv_publication_limit(old#>array['limits','cv','skills',cat]);
   webn:=private.cv_publication_limit(old#>array['limits','website','skills',cat]);
   cats:=cats||jsonb_build_array(jsonb_build_object('label',english,'items',group_items,'limits',jsonb_build_object('cv',cvn,'website',webn)));
   if english<>portuguese then
     t:=coalesce(translations->'pt','{}'::jsonb);
     t:=jsonb_set(t,array[pg_temp.cv_fingerprint(to_jsonb(english)::text)],to_jsonb(portuguese),true);
     translations:=jsonb_set(translations,'{pt}',t,true);
   end if;
 end loop;
 if jsonb_array_length(cats)<>(select count(*) from jsonb_each(k->'skills')) then raise exception 'Unmigrated skill category';end if;
 k:=jsonb_set(k,'{skills}',cats);
 old:=jsonb_set(old,'{translations}',translations,true);
 old:=jsonb_set(old,'{limits,cv}',((old#>'{limits,cv}')-'skills')||jsonb_build_object('summary',jsonb_array_length(fields->'summary'),'headline',jsonb_array_length(fields->'headline')));
 old:=jsonb_set(old,'{limits,website}',((old#>'{limits,website}')-'skills')||jsonb_build_object('summary',2,'headline',jsonb_array_length(fields->'headline'),'experience_summary',jsonb_build_object('start',2,'count',greatest(0,jsonb_array_length(fields->'summary')-2))));
 k:=jsonb_set(k,'{cv_usage}',old);
 -- Preserve the existing public presentation, but make it editable.
 raw:='Open to full-time roles';
 k:=jsonb_set(k,'{availability,public_label}',to_jsonb(raw),true);
 translations:=jsonb_set(translations,'{pt}',coalesce(translations->'pt','{}'::jsonb)||jsonb_build_object(pg_temp.cv_fingerprint(to_jsonb(raw)::text),'Busco vaga em tempo integral'),true);
 k:=jsonb_set(k,'{cv_usage,translations}',translations);
 perform vault.update_secret(sid,k::text);
end $migration$;

create or replace function private.cv_visible_skill_groups(k jsonb)
returns jsonb language sql immutable set search_path='' as $$
  with groups as (
    select value,pos from jsonb_array_elements(case when jsonb_typeof(k->'skills')='array' then k->'skills' else '[]'::jsonb end) with ordinality g(value,pos)
  ), selected as (
    select g.value->>'label' label,g.pos,coalesce((
      select jsonb_agg(s.item order by s.pos)
      from jsonb_array_elements(private.cv_strings(g.value->'items')) with ordinality s(item,pos)
      where s.pos<=private.cv_publication_limit(g.value#>'{limits,cv}')
        and nullif(btrim(s.item#>>'{}'),'') is not null
    ),'[]'::jsonb) items from groups g where jsonb_typeof(g.value->'label')='string'
  )
  select coalesce(jsonb_agg(jsonb_build_object('label',label,'items',items) order by pos) filter(where jsonb_array_length(items)>0),'[]'::jsonb) from selected
$$;
create or replace function private.cv_background_text(k jsonb, field text, separator text)
returns text language sql immutable set search_path='' as $$
  select coalesce(string_agg(btrim(v#>>'{}'),separator order by pos),'')
  from jsonb_array_elements(case when jsonb_typeof(k#>array['background',field])='array' then k#>array['background',field] else '[]'::jsonb end) with ordinality a(v,pos)
  where pos<=private.cv_publication_limit(k#>array['cv_usage','limits','cv',field])
    and jsonb_typeof(v)='string' and nullif(btrim(v#>>'{}'),'') is not null
$$;
revoke all on function private.cv_background_text(jsonb,text,text) from public,anon,authenticated,service_role;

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
    'headline', private.cv_background_text(k,'headline',' | '),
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
    'summary', private.cv_background_text(k,'summary',E'\n'),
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


create or replace function private.cv_source_payload(k jsonb, modified timestamptz)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'updated_at', modified,
    'revision', encode(sha256(convert_to(k::text,'UTF8')),'hex'),
    'source', coalesce((
      select jsonb_object_agg(key,value) from jsonb_each(k)
      where key in ('candidate','contact','location','background','availability','education','education_history',
                    'employment_history','projects','skills','languages','cv_usage')
    ),'{}'::jsonb)
  )
$$;
