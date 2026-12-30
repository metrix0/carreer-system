-- Run with psql -X -f tests/sql/cv.sql in a disposable, empty Postgres database only.
\set ON_ERROR_STOP on
begin;
create role anon;
create role authenticated;
create schema private;
create schema auth;
create schema vault;
grant usage on schema private to authenticated;
create function auth.uid() returns uuid language sql as $$
  select nullif(current_setting('test.uid', true), '')::uuid
$$;
create function private.is_owner() returns boolean language sql as $$
  select auth.uid() = '11111111-1111-4111-8111-111111111111'
$$;
create table vault.decrypted_secrets(name text primary key, decrypted_secret text, updated_at timestamptz default now());
insert into vault.decrypted_secrets(name, decrypted_secret) values
('career_radar_candidate_identity', 'invalid JSON, must not read'),
('career_radar_candidate_answers', '{
  "candidate":"Alex Example","source_documents":{"cv_en":{"text":"Alex Example\nEngineer | Web\nPRIVATE\nSUMMARY\nBuilds tools.\nTECH STACK\nPRIVATE"}},"compensation":"PRIVATE","declarations":"PRIVATE",
  "contact":{"portfolio":"https://example.org","phone":"123","recruitment_email":"test@example.org","github":{"url":"PRIVATE"}},
  "background":{"en":"Developer","usage":"PRIVATE"},
  "employment_history":[{"role":"Engineer","employer":"Studio","responsibilities":["Built tools",{"note":"PRIVATE"}],"salary":"PRIVATE","evidence":"PRIVATE"}],
  "projects":[{"name":"First","stack":["TypeScript",["PRIVATE"]],"metrics_source":"PRIVATE"},{"name":"Second"}],
  "education_history":[{"course":"Design","evidence":"PRIVATE"}],
  "skills":{"backend":["Node"],"evidence":["PRIVATE"],"databases":"PRIVATE"},
  "languages":{"english":"Advanced","notes":"PRIVATE"},
  "application_writing":{"cover_letter":"PRIVATE"}
}');
\ir ../../supabase/migrations/20261230134910_cv_profile.sql

\ir ../../supabase/migrations/20261230140924_cv_editor.sql
\ir ../../supabase/migrations/20261230143725_cv_editor_languages.sql
set local role anon;
do $$ begin
  perform public.get_cv_profile();
  raise exception 'Anonymous access';
exception when insufficient_privilege then null;
end $$;

set local role authenticated;
set local test.uid = '22222222-2222-4222-8222-222222222222';
do $$ begin
  perform public.get_cv_profile();
  raise exception 'Non-owner access';
exception when insufficient_privilege then null;
end $$;

do $$ begin
  perform public.get_cv_editor();
  raise exception 'Editor non-owner access';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform public.get_cv_editor_languages();
  raise exception 'Localized editor non-owner access';
exception when insufficient_privilege then null;
end $$;
set local test.uid = '11111111-1111-4111-8111-111111111111';
do $$
declare profile jsonb := public.get_cv_profile();
begin
  if profile - 'updated_at' is distinct from '{
    "version":1,"name":"Alex Example","summary":"Developer","portfolio":"https://example.org",
    "experience":[{"role":"Engineer","employer":"Studio","responsibilities":["Built tools"]}],
    "projects":[{"name":"First","stack":["TypeScript"]},{"name":"Second","stack":[]}],
    "education":[{"course":"Design"}],"skills":["Node"],"english":"Advanced"
  }'::jsonb then raise exception 'Unexpected projection'; end if;
end $$;
do $$
declare e jsonb := public.get_cv_editor();
begin
  if has_function_privilege('anon', 'public.get_cv_editor()', 'execute')
    or e::text like '%PRIVATE%' or e ?| array['english','spanish','skills','source_documents']
    or e->>'email' is distinct from 'test@example.org' or e->>'phone' is distinct from '123'
    or e->>'headline' is distinct from 'Engineer | Web' or e->>'summary' is distinct from 'Builds tools.'
    or e#>>'{groups,backend,0}' is distinct from 'Node'
    then raise exception 'Editor boundary failed'; end if;
end $$;
reset role;
update vault.decrypted_secrets set decrypted_secret = '{
  "source_documents":{
    "cv_pt_br":{"text":"Alex Example\nEngenharia | Web\nPRIVATE\nRESUMO\nCrio sites.\nTECH STACK\nPRIVATE"},
    "cv_en":{"text":"Alex Example\nEngineer | Web\nPRIVATE\nSUMMARY\nI make sites.\nTECH STACK        EDUCATION\nCSS       2021-2024 – Web Development, Academy\nEXPERIENCE AND PROJECTS\n2024 until now –Developer – Studio\n• Built a site.\n• Tested it.\nDemo — Example application\n• Added tests.\nLast — Second project\nMore projects in PRIVATE"}
  },
  "employment_history":[{"role":"Dev","period":"2024–atual","responsibilities":["Criei sites."]}],
  "projects":[{"name":"Demo"},{"name":"Last"}],
  "education_history":[{"course":"Web","period":"2021–2024"}]
}' where name = 'career_radar_candidate_answers';
set local role authenticated;
do $$
declare e jsonb := public.get_cv_editor_languages();
begin
  if has_function_privilege('anon','public.get_cv_editor_languages()','execute')
    or e::text like '%PRIVATE%' or e#>>'{pt,summary}' is distinct from 'Crio sites.'
    or e#>>'{en,education,0,course}' is distinct from 'Web Development'
    or e#>>'{en,experience,0,role}' is distinct from 'Developer'
    or e#>>'{en,experience,0,responsibilities,1}' is distinct from 'Tested it.'
    or e#>>'{en,projects,0,description}' is distinct from 'Example application'
    or e#>>'{en,projects,1,description}' is distinct from 'Second project'
    then raise exception 'Unexpected language projection'; end if;
end $$;
reset role;
update vault.decrypted_secrets set decrypted_secret = '{"candidate":"Changed"}'
where name = 'career_radar_candidate_answers';
set local role authenticated;
do $$ begin
  if public.get_cv_profile()->>'name' is distinct from 'Changed' then raise exception 'Stale projection'; end if;
end $$;
rollback;
