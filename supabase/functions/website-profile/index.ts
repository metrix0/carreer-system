// Netlify reads only the public CV projection. No client-supplied query or database identifier.
import postgres from "npm:postgres@3.4.7";
import { publicProfile } from "../../lib/website-knowledge.mjs";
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
 'background',k->'background',
 'contact',jsonb_build_object('github', k#>'{contact,github}','linkedin', k#>'{contact,linkedin}','recruitment_email',case when k#>>'{contact,recruitment_email}' ~* '^[a-z0-9._+-]+@johnvitor[.]com$' then k#>>'{contact,recruitment_email}' end,'portfolio',k#>'{contact,portfolio}'),
 'languages',jsonb_build_object('english',k#>'{languages,english}'),
 'location',jsonb_build_object('city',k#>'{location,city}','state',k#>'{location,state}','country',k#>'{location,country}'),
 'employment_history',(select jsonb_agg(jsonb_build_object('cv_id',w->'cv_id','role',w->'role','employer',w->'employer','period',w->'period','responsibilities',w->'responsibilities')) from jsonb_array_elements(k->'employment_history') w where w->>'cv_id' in ('job-imenu','job-1','job-2','auin-fellowship')),
 'education_history',(select jsonb_agg(jsonb_build_object('cv_id',w->'cv_id','institution',w->'institution','course',w->'course','period',w->'period')) from jsonb_array_elements(k->'education_history') w),
 'skills',(select jsonb_object_agg(key,value) from jsonb_each(k->'skills') where key in ('frontend','backend','databases','tools_and_infrastructure','ai_and_llms','integrations','programming_languages')),
 'cv_usage',jsonb_build_object('en',jsonb_build_object('skill_groups',k#>'{cv_usage,en,skill_groups}','row_order',k#>'{cv_usage,en,row_order}','hidden',k#>'{cv_usage,en,hidden}'),'pt',jsonb_build_object('skill_groups',k#>'{cv_usage,pt,skill_groups}','row_order',k#>'{cv_usage,pt,row_order}','hidden',k#>'{cv_usage,pt,hidden}'),'translations',(select jsonb_object_agg(l.key,(select jsonb_object_agg(t.key,t.value) from jsonb_each(l.value) t where t.key ~ '^(background[.]|skills[.]|education_history[.]|languages[.]english|employment_history[.](job-imenu|job-1|job-2|auin-fellowship)[.](role|employer|period|responsibilities)$)')) from jsonb_each(k#>'{cv_usage,translations}') l))
 ) as source from src
`;
    if(!row?.source?.background)throw Error("Unavailable");
    const profile={en:publicProfile(row.source,"en"),pt:publicProfile(row.source,"pt")};
    return Response.json(profile,{headers:{"cache-control":"no-store"}});
  }catch{
    return new Response(null,{status:503});
  }
});
