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

Database baseline: `supabase/schema.sql`; incremental changes: `supabase/migrations/`. Private historical imports use `scripts/prepare-import.ts` and stay outside Git. Shared browser launcher setup: `scripts/shared-browser/install.ps1`. See [AGENTS.md](AGENTS.md) for task permissions and reporting rules.

## Recruiting tracker

Use the private Career Radar Supabase connection and the [current schema](supabase/schema.sql). Read all relevant pages. Skip `synthetic:` source keys, `source_data.synthetic=true`, linked records and `synthetic_` threads. Respect `dashboard_jobs.in_trash`. Preserve history and link genuine new replies to the original job.

### Claims and sessions

Generate one run UUID. Use the same resource and UUID for `acquire`, `renew` and `release`.

```sql
select private.recruiting_claim('application:<job_uuid>', '<run_uuid>'::uuid, 'acquire');
```

Claim `discovery` for broad searches. Claim `application:<job_uuid>` before portal work or changing a job. For email writes, claim the matched job first, then `email:<gmail_thread_id>`. Read-only mail checks need no claim. Skip busy resources. Renew before each action or write, after long calls and at least every minute. Stop on lost claims or errors. Release in reverse order on all exits, including handoff. Claims expire after 15 minutes.

Use the signed-in Brave extension for live handoffs. For headless Edge via RDC, follow the local `%USERPROFILE%\AI-Apps\READMEAI.md`. Acquire the exclusive browser lock before opening `%LOCALAPPDATA%\AI-Browser\UserData`. Leave any existing visible session untouched. Close only your own headless context before releasing the lock.

Upsert `portal_sessions` by portal with a clean HTTPS URL, `checked_at=now()`, safe reason and state. Use `active` only after verifying the correct account, `login` for missing or wrong sessions, `offline` for outages and `blocked` for other failures. Alert even if saving fails.

### Knowledge

Read only needed paths from `career_radar_candidate_answers` in Vault. Gather uses `gather_prerequisites`, `search_criteria`, `eligibility` including undisclosed pay, `availability`, and `compensation.minimum_brl_monthly` and `desired_brl_monthly`. Check relevant education, skills and languages. Apply follows `application_writing`. Access separate identity fields only when required for an authorized form.

For confirmed reusable answers, lock with `vault.update_secret(id)` in a transaction, reread the document, merge the targeted change with scope and date, then save with `vault.update_secret`. Keep employer-specific evidence on its job.

### Jobs and tasks

- Reuse `applications.source_key`. Preserve `created_at`, aliases and existing `source_data`. Check `updated_at` before writes and refresh on conflicts. Avoid no-op updates that reset inactivity. Leave `stage_events` to triggers.
- Gather stores `company`, `position`, `source_url`, `portal`, `remote` including location, `contract_type`, `salary` with units, `deadline` if published, `requirements`, `eligibility`, `importance` and `importance_reason`. Record undisclosed terms explicitly. Keep dated evidence, requisition, job language and description in `source_data`.
- Assign concrete blockers to `Candidate` for personal actions or `Agent` for research and recovery. Keep uncertain jobs out of both queues until verified. Waiting belongs in `next_action`. Preserve `[dismissed]` notes. Set `status='completed'` and `completed_at` together only after verified resolution.
- For an accessible five-star draft, set `next_action` and `source_data.review_ready_at`. No attempt marker or stage change. To prepare an expired draft again, require a fresh owner request and verify no prior submission before clearing the marker.
- For authorized 0–4 submissions, set `source_data.submission_in_progress` with time and channel. This removes the job from the queue. Keep a receipt-check task for uncertain outcomes. Clear the marker only on verified success or confirmed failure.
- On verification, save `submission_verified=true`, evidence in `confirmation`, `submitted_at` if known, stage, channel, CV version and answers atomically. In `source_data.submission_details` use `custom_answers` for employer questions and `other_answers` for routine fields, selected options and attachment filenames. Both are arrays of `{question, answer}`. Omit skipped fields, identity and contact data, health, demographics, pay history and credentials.
- Upsert Gmail tasks by actual `gmail_thread_id` with a verified `#all/<threadId>` URL, short safe title, `responsible='Candidate'` and verified deadlines. For matched positives set `application_id`, `last_stage` and latest positive inbound `positive_at`. Leave all three null for uncertain matches. New actions are pending. Reopen completed tasks only for newer actionable mail and clear `completed_at` atomically. Never infer submission or interview dates from a positive reply.
