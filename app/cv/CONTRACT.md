# CV preview integration

**Review before rollout.** The dashboard can link to `/cv` when enabled. Keep the dashboard button disabled until the owner approves wiring. The optional route `/cv?application_id=<uuid>` accepts a single hyphenated UUID. Duplicate or malformed IDs show a warning. Valid IDs currently have no effect on the data. Future tailoring must verify application access separately before use.

The static export includes a public loading shell. After Supabase session initialization the client calls `public.get_cv_profile()` with no arguments. The private reader requires a non-null auth user and the existing confirmed-owner check. There is no demo bypass, tracker query, customization service, write, generated file or fallback to full Knowledge. A missing RPC leaves the preview unavailable.

## Response v1

The result is a JSON object. Only the following fields are in scope. All scalar profile values are optional strings. Lists preserve source order and default to empty. The page deduplicates skill labels.

| Response | Source in the existing Candidate Knowledge record |
| --- | --- |
| `version`, `updated_at` | Number 1 and source record modification timestamp |
| `name`, `summary` | `candidate`, `background.en` |
| `city`, `country` | Corresponding fields under `location` |
| `portfolio`, `linkedin`, `github` | Corresponding fields under `contact` |
| `experience[]` | `employment_history[]` with role, employer, period and responsibilities (string list) |
| `projects[]` | Name, description and stack (string list) from each project |
| `education[]` | Course, institution and period from `education_history[]` |
| `skills[]` | String lists under skills for programming_languages, frontend, backend, databases, tools_and_infrastructure and ai_and_llms |
| `english`, `spanish` | Corresponding fields under `languages` |

Keep approved text fields free of private annotations. New fields are excluded until explicitly reviewed in both SQL and the client. The reader never requests the identity record. Phone, email, compensation, declarations, evidence, notes and application answers are outside this contract.

## Database handoff

Coordinate the field list and migration `20261230134910_cv_profile.sql` with the schema maintainer before applying it or adding it to the fresh schema. It depends on `private.is_owner()`, authenticated usage on the private schema and the existing Vault record. It adds functions only. No recruiting table changes are needed.

Verify in an empty disposable PostgreSQL database with `psql -X -f tests/sql/cv.sql`. The test creates synthetic roles and records inside a rolled-back transaction. After coordinated installation verify the authenticated owner response, denial for a non-owner and anonymous denial before enabling the dashboard link.
