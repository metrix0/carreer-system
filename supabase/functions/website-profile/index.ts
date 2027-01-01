// Netlify reads only the public CV projection. No client-supplied query or database identifier.
import postgres from "npm:postgres@3.4.7";
import { publicProfile } from "../../../lib/website-knowledge.mjs";
const expected = "32f3434b8b53367afca4cef0bc054389b82bfe359d7799d0b144f7bbbccbbe2f";
const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, {
  max: 1, prepare: false, idle_timeout: 12, connect_timeout: 4,
});
async function permitted(req:Request){
  const token=req.headers.get("x-profile-key");
  if(!token || !/^[a-f0-9]{64}$/.test(token))return false;
  const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));
  const hex=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
  return hex===expected;
}
Deno.serve(async req=>{
  if(req.method!=="GET" || !(await permitted(req)))return new Response(null,{status:401});
  try {
    const [row] = await sql`
with src as (
 select private.cv_source_payload(decrypted_secret::jsonb,updated_at)->'source' as k
 from vault.decrypted_secrets where name='career_radar_candidate_answers'
)
select jsonb_build_object(
 'candidate',k->'candidate',
 'background',jsonb_build_object('headline',k#>'{background,headline}','summary',k#>'{background,summary}'),
 'availability',jsonb_build_object('public_label',k#>'{availability,public_label}'),
 'contact',jsonb_build_object('github', k#>'{contact,github}','linkedin', k#>'{contact,linkedin}','recruitment_email',case when k#>>'{contact,recruitment_email}' ~* '^[a-z0-9._+-]+@johnvitor[.]com$' then k#>>'{contact,recruitment_email}' end,'portfolio',k#>'{contact,portfolio}'),
 'languages',jsonb_build_object('english',k#>'{languages,english}'),
 'location',jsonb_build_object('city',k#>'{location,city}','state',k#>'{location,state}','country',k#>'{location,country}'),
 'employment_history',(select coalesce(jsonb_agg(jsonb_build_object('role',w->'role','employer',w->'employer','start_date',w->'start_date','end_date',w->'end_date','period',w->'period','responsibilities',w->'responsibilities') order by pos),'[]'::jsonb) from jsonb_array_elements(coalesce(k->'employment_history','[]'::jsonb)) with ordinality as items(w,pos)),
 'education_history',(select coalesce(jsonb_agg(jsonb_build_object('institution',w->'institution','course',w->'course','start_date',w->'start_date','end_date',w->'end_date','period',w->'period') order by pos),'[]'::jsonb) from jsonb_array_elements(coalesce(k->'education_history','[]'::jsonb)) with ordinality as items(w,pos)),
 'projects',(select coalesce(jsonb_agg(jsonb_build_object('name',w->'name','description',w->'description','emoji',w->'emoji','url',w->'url','url_label',w->'url_label','source_url',w->'source_url','source_url_label',w->'source_url_label') order by pos),'[]'::jsonb) from jsonb_array_elements(coalesce(k->'projects','[]'::jsonb)) with ordinality as items(w,pos)),
 'skills',(select coalesce(jsonb_agg(jsonb_build_object('label',w->'label','items',w->'items','limits',w->'limits') order by pos),'[]'::jsonb) from jsonb_array_elements(case when jsonb_typeof(k->'skills')='array' then k->'skills' else '[]'::jsonb end) with ordinality as items(w,pos)),
 'cv_usage',jsonb_build_object('limits',k#>'{cv_usage,limits}','translations',k#>'{cv_usage,translations}')

 ) as source from src
`;
    if(!row?.source?.background || !row?.source?.cv_usage?.limits?.website)throw Error("Unavailable");
    const profile={en:publicProfile(row.source,"en"),pt:publicProfile(row.source,"pt"),cv:{en:publicProfile(row.source,"en",new Set(),"cv"),pt:publicProfile(row.source,"pt",new Set(),"cv")}};
    return Response.json(profile,{headers:{"cache-control":"no-store"}});
  }catch{
    return new Response(null,{status:503});
  }
});

