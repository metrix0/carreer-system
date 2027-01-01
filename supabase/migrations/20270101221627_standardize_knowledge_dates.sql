-- Canonical history dates: YYYY, YYYY-MM or YYYY-MM-DD; omitted end_date = ongoing.
-- Derived periods are output-only, not stored on the Knowledge records.
CREATE OR REPLACE FUNCTION private.cv_history_date_label(v text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 select case
 when v ~ '^[1-9][0-9]{3}$' then v
 when v ~ '^[1-9][0-9]{3}-(0[1-9]|1[0-2])(-([0-2][0-9]|3[01]))?$'
 then (array['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'])[substring(v,6,2)::integer]||' '||left(v,4)
 end
$$;
REVOKE ALL ON FUNCTION private.cv_history_date_label(text) FROM public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.cv_history_period(item jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 select case when private.cv_history_date_label(item->>'start_date') is not null
 then private.cv_history_date_label(item->>'start_date')||'–'||coalesce(private.cv_history_date_label(item->>'end_date'),'Present')
 else private.cv_text(item->'period') end
$$;
REVOKE ALL ON FUNCTION private.cv_history_period(jsonb) FROM public,anon,authenticated,service_role;

-- Compatibility for already deployed consumers: derive the period on read.
-- The canonical Vault document itself never contains these projected strings.
CREATE OR REPLACE FUNCTION private.cv_source_payload(k jsonb, modified timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 select jsonb_build_object(
   'updated_at',modified,
   'revision',encode(sha256(convert_to(k::text,'UTF8')),'hex'),
   'source',coalesce((
     select jsonb_object_agg(key,case
       when key in ('employment_history','education_history') and jsonb_typeof(value)='array' then
         (select coalesce(jsonb_agg(
           case when jsonb_typeof(item)='object' and private.cv_history_period(item) is not null
             then item||jsonb_build_object('period',private.cv_history_period(item)) else item end
           order by pos),'[]'::jsonb) from jsonb_array_elements(value) with ordinality a(item,pos))
       else value end)
     from jsonb_each(k)
     where key in ('candidate','contact','location','background','education','education_history',
                   'employment_history','projects','skills','languages','cv_usage')
   ),'{}'::jsonb)
 )
$$;

-- Automatic CV generation uses the same computed period as the website and manual CV.
CREATE OR REPLACE FUNCTION private.cv_visible_rows(k jsonb, section text)
RETURNS TABLE(item jsonb,pos bigint) LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 select case when section in ('employment_history','education_history')
   and private.cv_history_period(candidate.item) is not null
   then candidate.item||jsonb_build_object('period',private.cv_history_period(candidate.item)) else candidate.item end,candidate.pos
 from jsonb_array_elements(case when jsonb_typeof(k->section)='array' then k->section else '[]'::jsonb end)
 with ordinality as candidate(item,pos)
 where jsonb_typeof(candidate.item)='object'
 and candidate.pos <= private.cv_publication_limit(k#>array['cv_usage','limits','cv',section])
 order by candidate.pos
$$;

-- Owner editor enforces the same canonical fields on future saves.
CREATE OR REPLACE FUNCTION private.validate_knowledge_history(rows jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE item jsonb; result jsonb:='[]'::jsonb; s text; e text; date_precision integer;
BEGIN
 IF jsonb_typeof(rows) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'History must be a list' USING ERRCODE='22023'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(rows) LOOP
  IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR item ?| array['period','documented_contract_start','documented_contract_end'] THEN
   RAISE EXCEPTION 'Use Start date and End date, not Period or contract dates' USING ERRCODE='22023';
  END IF;
  s:=item->>'start_date'; e:=nullif(item->>'end_date','');
  IF jsonb_typeof(item->'start_date') IS DISTINCT FROM 'string' OR private.cv_history_date_label(s) IS NULL OR
    (e IS NOT NULL AND (jsonb_typeof(item->'end_date') IS DISTINCT FROM 'string' OR private.cv_history_date_label(e) IS NULL)) THEN
   RAISE EXCEPTION 'Use YYYY, YYYY-MM or YYYY-MM-DD for history dates' USING ERRCODE='22023';
  END IF;
  IF length(s)=10 THEN PERFORM s::date; END IF;
  IF length(e)=10 THEN PERFORM e::date; END IF;
  IF e IS NOT NULL THEN
   date_precision:=least(length(s),length(e));
   IF left(e,date_precision)<left(s,date_precision) THEN RAISE EXCEPTION 'End date precedes start date' USING ERRCODE='22023'; END IF;
  ELSE item:=item-'end_date';
  END IF;
  result:=result||jsonb_build_array(item);
 END LOOP;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION private.validate_knowledge_history(jsonb) FROM public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.write_knowledge_field(p_identity boolean, p_key text, p_expected jsonb, p_replacement jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare
 secret_id uuid;
 doc jsonb;
 actual jsonb;
 replacement jsonb;
begin
 if auth.uid() is null or not private.is_owner() then
  raise exception 'Owner access required' using errcode='42501';
 end if;
 if p_identity is null or nullif(btrim(p_key),'') is null or
    jsonb_typeof(p_replacement) is distinct from 'array' or jsonb_array_length(p_replacement)<>1 then
  raise exception 'Invalid knowledge field' using errcode='22023';
 end if;
 select id into strict secret_id from vault.secrets
 where name=case when p_identity then 'career_radar_candidate_identity' else 'career_radar_candidate_answers' end;
 perform vault.update_secret(secret_id);
 select decrypted_secret::jsonb into strict doc from vault.decrypted_secrets where id=secret_id;
 if jsonb_typeof(doc) is distinct from 'object' then
  raise exception 'Unexpected knowledge format' using errcode='22023';
 end if;
 actual:=case when doc ? p_key then jsonb_build_array(doc->p_key) else '[]'::jsonb end;
 if actual is distinct from p_expected then
  raise exception 'Field changed. Reload before saving.' using errcode='40001';
 end if;
 replacement:=p_replacement->0;
 if not p_identity and p_key in ('employment_history','education_history') then
  replacement:=private.validate_knowledge_history(replacement);
 end if;
 perform vault.update_secret(secret_id,jsonb_set(doc,array[p_key],replacement,true)::text);
 return private.read_candidate_knowledge();
end $$;

-- Validate synthetic inputs before touching the real canonical document.
DO $test$ BEGIN
 ASSERT private.cv_history_period('{"start_date":"2026-05-18"}'::jsonb)='May 2026–Present';
 ASSERT private.cv_history_period('{"start_date":"2025-01","end_date":"2026"}'::jsonb)='Jan 2025–2026';
 ASSERT private.cv_history_period('{"period":"2023–2027"}'::jsonb)='2023–2027';
 ASSERT private.validate_knowledge_history('[{"start_date":"2026","end_date":""}]'::jsonb)='[{"start_date":"2026"}]'::jsonb;
 BEGIN
  PERFORM private.validate_knowledge_history('[{"start_date":"2026","period":"2026–Present"}]'::jsonb);
  RAISE EXCEPTION 'Legacy field accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL;
 END;
END $test$;

-- Convert known periods to canonical dates without assuming a day or month.
-- Fail rather than drop an unrecognized historical period.
DO $migration$
DECLARE
 sid uuid; k jsonb; before_k jsonb; section text; item jsonb; rows jsonb;
 p text; left_label text; right_label text; start_value text; end_value text;
 first_highlight jsonb; highlights jsonb; verified jsonb;
BEGIN
 SELECT id INTO STRICT sid FROM vault.decrypted_secrets WHERE name='career_radar_candidate_answers';
 PERFORM vault.update_secret(sid);
 SELECT decrypted_secret::jsonb INTO STRICT k FROM vault.decrypted_secrets WHERE id=sid;
 before_k:=k;
 FOREACH section IN ARRAY ARRAY['employment_history','education_history'] LOOP
  IF jsonb_typeof(k->section) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Missing history: %',section; END IF;
  rows:='[]'::jsonb;
  FOR item IN SELECT value FROM jsonb_array_elements(k->section) LOOP
   p:=item->>'period';
   left_label:=btrim(split_part(p,'–',1));
   right_label:=btrim(split_part(p,'–',2));
   start_value:=coalesce(nullif(item->>'documented_contract_start',''),nullif(item->>'start_date',''));
   -- AUIN's legacy first-of-month placeholder was never an exact day.
   IF item->>'employer'='UNESP Innovation Agency (AUIN)' AND p='Jan 2025–Present' AND start_value='2025-01-01' THEN
     start_value:='2025-01';
   END IF;
   IF start_value IS NULL THEN
     IF left_label ~ '^[1-9][0-9]{3}$' THEN start_value:=left_label;
     ELSE RAISE EXCEPTION 'Unrecognized start date in %',section;
     END IF;
   END IF;
   end_value:=nullif(item->>'end_date','');
   IF end_value IS NULL AND p IS NOT NULL THEN
    IF right_label ~ '^[1-9][0-9]{3}$' THEN end_value:=right_label;
    ELSIF right_label NOT IN ('Present','Atual','') THEN RAISE EXCEPTION 'Unrecognized end date in %',section;
    END IF;
   END IF;
   IF private.cv_history_date_label(start_value) IS NULL OR
     (end_value IS NOT NULL AND private.cv_history_date_label(end_value) IS NULL) THEN RAISE EXCEPTION 'Invalid history date'; END IF;
   item:=(item-array['period','documented_contract_start','documented_contract_end','start_date','end_date'])
     || jsonb_build_object('start_date',start_value)
     || CASE WHEN end_value IS NOT NULL THEN jsonb_build_object('end_date',end_value) ELSE '{}'::jsonb END;
   rows:=rows||jsonb_build_array(item);
  END LOOP;
  k:=jsonb_set(k,ARRAY[section],private.validate_knowledge_history(rows),false);
 END LOOP;

 -- All skill categories are lists, not a one-off nested "tools" object.
 IF jsonb_typeof(k#>'{skills,web_design_tools}')='object' AND
    jsonb_typeof(k#>'{skills,web_design_tools,tools}')='array' AND
    ((k#>'{skills,web_design_tools}')-'tools')='{}'::jsonb THEN
   k:=jsonb_set(k,'{skills,web_design_tools}',k#>'{skills,web_design_tools,tools}',false);
 END IF;

 -- Experience highlights share one ordered list instead of two differently named fields.
 first_highlight:=k#>'{experience,overall_web_delivery}';
 IF jsonb_typeof(first_highlight)='string' AND jsonb_typeof(k#>'{experience,highlights}')='array' THEN
   SELECT jsonb_build_array(first_highlight)||coalesce(jsonb_agg(value ORDER BY pos) FILTER(WHERE value<>first_highlight),'[]'::jsonb)
     INTO highlights FROM jsonb_array_elements(k#>'{experience,highlights}') WITH ORDINALITY a(value,pos);
   k:=jsonb_set(k,'{experience,highlights}',highlights,false)#-'{experience,overall_web_delivery}';
   IF k ? 'application_writing' THEN
     k:=jsonb_set(k,'{application_writing}',replace((k->'application_writing')::text,'experience.overall_web_delivery','experience.highlights')::jsonb,false);
   END IF;
 END IF;

 IF k IS DISTINCT FROM before_k THEN PERFORM vault.update_secret(sid,k::text); END IF;
 SELECT decrypted_secret::jsonb INTO STRICT verified FROM vault.decrypted_secrets WHERE id=sid;
 IF verified IS DISTINCT FROM k THEN RAISE EXCEPTION 'Knowledge migration verification failed'; END IF;
END $migration$;
