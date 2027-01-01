# CV editor integration

The dashboard can link to `/cv` when enabled. Keep the dashboard button disabled until the owner approves wiring. The optional route `/cv?application_id=<uuid>` accepts a single hyphenated UUID. Duplicate or malformed IDs show a warning. Valid IDs currently have no effect on the data. Future tailoring must verify application access separately before use.

The static export includes a public loading shell. After Supabase session initialization the client calls `public.get_cv_knowledge()` with no arguments. The private reader requires a non-null auth user and the existing confirmed-owner check. There is no demo bypass, tracker query, customization service, generated file or fallback to full Knowledge. The endpoint adds `cv_override_expected`, a compare-and-swap token containing only the saved CV-specific fields. A missing RPC leaves the preview unavailable.

## Editor response v1

The result is a JSON object. Only the following fields are in scope. All scalar profile values are optional strings. Lists preserve source order and default to empty. The page deduplicates skill labels within each group.

| Response | Source in the existing Candidate Knowledge record |
| --- | --- |
| `version`, `updated_at` | Number 1 and source record modification timestamp |
| `name`, `headline`, `summary` | Candidate name, title line and only the delimited summary in the saved English CV |
| `city`, `country` | Corresponding fields under `location` |
| `portfolio`, `linkedin`, `github` | Corresponding fields under `contact` |
| `experience[]` | `employment_history[]` with role, employer, period and responsibilities (string list) |
| `projects[]` | Name, URL, description, stack and responsibilities (string lists) from each project |
| `education[]` | Course, institution and period from `education_history[]` |
| `groups` | String lists for frontend, backend, databases, programming, tools (including integrations) and AI |
| `phone`, `email` | Current phone and recruitment email from contact |
| `average` | Self-reported education average on the saved ten-point scale |
| `pt.headline`, `pt.summary` | Title and delimited summary of the saved Brazilian Portuguese CV |
| `en.experience`, `en.projects`, `en.education` | Same approved lists with English wording matched by dates or project name in the saved English CV. Unmatched fields retain their structured values. |

The editor keeps independent EN and PT drafts and saves changed textual content explicitly via `public.save_cv_knowledge(p_expected,p_overrides)`. The owner-only write delegates to the existing Knowledge field CAS for `cv_overrides` in the encrypted Candidate Knowledge document. Only differences from the live inherited CV base are stored. Omitted overrides track Knowledge, including future changes; intentional CV omissions and language-specific wording remain explicit. Save both language drafts together. Reset restores the active language from the last saved snapshot; Use Knowledge defaults removes overrides for that language on the next save. Navigation or refresh discards unsaved edits. Photos, flags and footer labels remain local. `/knowledge` marks inherited Knowledge fields as CV linked, and shows only additional or different CV-specific text in CV cards with a link to edit; the full CV remains available in the editor. It does not create duplicate stored knowledge. Structured Knowledge wins in case of factual conflicts. The job-tailoring API remains restricted to its original structured Knowledge projection. Summary accepts Markdown with raw HTML and image embeds disabled. Only absolute HTTP(S) links are clickable. The default photo uses the portfolio site's public portrait with no referrer. Local photo replacements stay in browser memory. Each preview section starts a new 816 × 1056 CSS pixel Letter sheet. Overflow continues on more sheets at the same scale.

The original `get_cv_profile()` RPC and `parseProfile` remain separate and do not gain contact fields. Never return raw saved CV text, notes, private application answers, identity, pay or declarations. Treat unknown fields as private.

## Database setup

Apply the CV profile, editor and editor languages migrations in that order. They depend on the existing confirmed-owner check, private schema usage and encrypted Candidate Knowledge. They do not write profile or recruiting records. The synthetic isolation test runs in an empty disposable database with `psql -X -f tests/sql/cv.sql` and rolls back.
