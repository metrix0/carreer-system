-- Preserve the live structured Knowledge availability label for the public site.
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
     where key in ('candidate','contact','location','background','availability','education','education_history',
                   'employment_history','projects','skills','languages','cv_usage')
   ),'{}'::jsonb)
 )
$$;
