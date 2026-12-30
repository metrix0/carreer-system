# Career Radar

Private recruitment workspace: https://carreer.johnvitor.com. Next.js dashboard, Supabase live data, Git-triggered Vercel deployment.

## One home for each kind of information

| Information | Maintained source |
| --- | --- |
| Workflow, permissions and verification | [AGENTS.md](AGENTS.md) |
| Candidate facts, approved answers and writing templates | Private Supabase Candidate Knowledge (`career_radar_candidate_answers`) |
| Required sensitive identity fields | Separate protected Vault record |
| Applications, actions, evidence and history | Supabase `applications`, `tasks`, `stage_events` |

The owner can search, edit and extend the encrypted candidate and identity records at [/knowledge](https://carreer.johnvitor.com/knowledge). Gather prerequisites group eligibility, availability, salary requirements and additional search rules. Private identity stays hidden until revealed. Saves compare the edited field with its original value before updating the shared record. Gmail and employer portals provide original evidence; the tracker links to it. Historical imports are backups.

## Project prompt

Use this short entry point in the Recruiting project settings. Keep operating rules and candidate facts in their maintained sources:

> Before work, read https://github.com/metrix0/carreer-system/blob/main/AGENTS.md and run only the requested task. Choose Build, Gather, Apply, or Followed up. Keep replies brief.

Manual prompts and schedules select the task outside the dashboard. Gather and Apply update one Jobs row. Gathered at uses `created_at` and Applied at uses `submitted_at`. Verified submissions sort below open opportunities. Positive threads also appear in Followed up. The dashboard reads last-observed portal sessions, never credentials. Agents record checks in `portal_sessions`. Active observations expire after one hour. The submission queue covers 0–4 stars. A separate review queue holds eligible five-star jobs for prefill and owner submission. Unrated jobs and outstanding drafts stay out of both queues. The dashboard computes Trash from the latest job or task activity on applications and positive replies after 60 days. Restore refreshes activity without rewriting history.

## Development

Node 20.9+. Run `npm ci`, `npm run dev`. Required checks: `npm run typecheck`, `npm test`, `npm run build`.

The build exports `out/`. Public Supabase settings are in `lib/supabase.ts`, with optional overrides in `.env.local`. Never put a privileged key in client code. Owner-only RLS protects pipeline data; only the confirmed owner can read Knowledge through a narrow RPC. The dashboard renders stored rows only. Synthetic examples use the `synthetic:` source key prefix and a non-agent owner so they never enter the Apply queue.

Database baseline: `supabase/schema.sql`; incremental changes: `supabase/migrations/`. Private historical imports use `scripts/prepare-import.ts` and stay outside Git. Shared browser launcher setup: `scripts/shared-browser/install.ps1`. Operational browser and privacy rules live only in AGENTS.md.
