# CV editor integration

The dashboard can link to `/cv` when enabled. Keep the dashboard button disabled until the owner approves wiring. The optional route `/cv?application_id=<uuid>` accepts a single hyphenated UUID. Duplicate or malformed IDs show a warning. Valid IDs currently have no effect on the data. Future tailoring must verify application access separately before use.

The static export includes a public loading shell. After Supabase session initialization the client calls `public.get_cv_editor()` with no arguments. The private reader requires a non-null auth user and the existing confirmed-owner check. There is no demo bypass, tracker query, customization service, write, generated file or fallback to full Knowledge. A missing RPC leaves the preview unavailable.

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

The editor uses in-memory changes only. Reset reloads Knowledge. Navigation or refresh discards the draft. The default photo uses the portfolio site's public portrait with no referrer. Local photo replacements stay in browser memory. Each preview section starts a new 816 × 1056 CSS pixel Letter sheet. Overflow continues on more sheets at the same scale.

The original `get_cv_profile()` RPC and `parseProfile` remain separate and do not gain contact fields. Never return raw saved CV text, notes, private application answers, identity, pay or declarations. Treat unknown fields as private.

## Database setup

Apply the CV profile migration before the CV editor migration. Both depend on the existing confirmed-owner check, private schema usage and encrypted Candidate Knowledge. Neither writes profile or recruiting records. The synthetic isolation test runs in an empty disposable database with `psql -X -f tests/sql/cv.sql` and rolls back.
