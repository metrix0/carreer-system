# Recruiting tracker

Follow [AGENTS.md](../AGENTS.md) for permissions and alerts. Use the private Career Radar Supabase connection and [schema](../supabase/schema.sql). Read all relevant pages. Exclude jobs with `synthetic:` source keys or `source_data.synthetic=true`, their linked records and `synthetic_` threads.

## Claims and portal sessions

Generate one run UUID. Use the same resource and UUID for `acquire`, `renew` and `release`.

```sql
select private.recruiting_claim('application:<job_uuid>', '<run_uuid>'::uuid, 'acquire');
```

| Resource | When to claim |
| --- | --- |
| `discovery` | Before a broad search |
| `application:<job_uuid>` | Before portal work or a job update |
| `email:<gmail_thread_id>` | Before a thread update, after claiming the matched job |
| `follow-up:<normalized_mailbox>` | Before a scan that can advance the Gmail marker |

Read-only mail checks that leave the marker unchanged need no claim. Skip busy resources. Renew before actions and writes, after long calls and at least once a minute. Claims expire after 15 minutes. Stop on errors or lost claims. Release in reverse order on every exit, including handoff.

For headless Edge via RDC, follow `%USERPROFILE%\AI-Apps\READMEAI.md`. Lock the shared browser before opening `%LOCALAPPDATA%\AI-Browser\UserData`. Leave visible sessions untouched. Close only your headless context before releasing the lock. See the [Windows launcher installer](../scripts/shared-browser/install.ps1).

Upsert `portal_sessions` by portal with a clean HTTPS URL, `checked_at=now()`, safe reason and state. Use `active` for verified account access, `login` for missing or wrong sessions, `offline` for outages and `blocked` for other failures. Active checks expire after one hour. Alert even if saving fails.

## Knowledge

Read only needed paths from Vault’s `career_radar_candidate_answers`. **Job preferences** uses `search_criteria`, `eligibility`, `availability`, `compensation.targets_gross_monthly`, `compensation.target_policy` and `compensation.undisclosed_salary` (plus optional additional search rules). Compare gross monthly pay in the relevant contract currency; targets are preferences, not hard filters. Undisclosed pay is allowed at lower priority. Verify schedule compatibility and mandatory degree requirements; no arbitrary weekly-hours filter. Qualification facts are in `education_history` (degree, institution, status), `education` (graduation timing and academic results), `employment_history`, `projects`, `skills`, `languages` and `experience`. Use `employment_history` to determine the current/most recent employer. Work and education rows store `start_date` and, for ended or expected-to-end periods, `end_date` as ISO partial dates (YYYY, YYYY-MM or YYYY-MM-DD). An omitted end date denotes ongoing; do not invent unknown months/days or maintain a separate period string. Skill categories and their items are ordered arrays, with per-category publication caps. The official institution name is in the applicable education-history entry, while its short institution label is used by the CV. The ordered `background.summary` list is the canonical professional summary, not an application template. Access separate identity fields only when required for an authorized form.

**Application guidance** is writing instructions and reusable answers, not a second profile. Follow the ordered `application_writing.strengths`; use current facts from `employment_history`, `experience.highlights` and `languages.english`. Resolve any template facts against Knowledge before use. Do not infer claims or certifications.

**CV and Website** badges identify the actual ordinary Knowledge fields rendered. Knowledge owns content and order: each output takes the first N records or skills in the current arrays, using its numeric limits in Work & skills → CV & website limits. No ID, name, or independently saved order selects entries. Edit, add, remove or reorder facts in Knowledge; the CV page uses tagged draft copies for local edits and printing; permanent changes belong in Knowledge. The owner-only `get_cv_source()` exposes the canonical CV fields, and `save_knowledge_field` performs checked writes. Source-text-fingerprinted translations are presentation only and follow the unchanged text across reorders. Do not put raw CV copies, document metadata, file hashes, retrieved dates, source precedence, historical metrics or contract snapshots, evidence/confirmation notes, null placeholders, or independently duplicated profile facts in Knowledge. Keep technical metadata in the database or project code, and original documents outside Knowledge. Use the database-managed timestamp; never create editable title, schema version or update-date fields. Never recreate CV-specific facts or overrides. The website endpoint explicitly projects public fields only.

For confirmed reusable answers, lock with `vault.update_secret(id)`, reread, merge only the current reusable fact, then save with `vault.update_secret` in the same transaction. Keep employer-specific evidence on the job.

## Jobs

Reuse `applications.source_key`. Preserve `created_at`, aliases and existing `source_data`. Check `updated_at` before writes and refresh on conflicts. Triggers maintain `stage_events`. Avoid no-op updates. After 60 days without job or task activity, `dashboard_jobs.in_trash` hides verified applications and jobs with positive replies. Link new replies to the original job.

- **Gather** — Store `company`, `position`, `source_url`, `portal`, `remote` including location, `contract_type`, `salary` with units, published `deadline`, `requirements`, `eligibility`, `importance` and `importance_reason`. Mark undisclosed terms explicitly. Keep dated evidence, requisition, language and description in `source_data`.
- **Five-star handoff** — For an accessible draft set `next_action` and `source_data.review_ready_at`. Leave stage and attempt fields unchanged. Clear the handoff only on a new owner request after ruling out submission.
- **Authorized 0–4 star attempt** — Set `source_data.submission_in_progress` with time and channel. This removes the job from the queue. Keep a receipt-check task for uncertain outcomes. Clear the marker only on verified success or confirmed failure.
- **Verified submission** — Save `submission_verified=true`, receipt evidence in `confirmation`, `submitted_at` if known, stage, channel, CV version and answers atomically. In `source_data.submission_details`, store arrays of `{question, answer}` under `custom_answers` for employer questions and `other_answers` for routine fields, selections and attachment filenames. Omit skipped fields, identity and contact data, health, demographics, pay history and credentials.

## Tasks and Gmail

Assign personal actions to `Candidate` and research or recovery to `Agent`. Keep uncertain jobs out of both queues until verified. Use `next_action` for waiting. Preserve `[dismissed]` notes. Set `status='completed'` and `completed_at` together only after verified resolution.

Upsert by actual `gmail_thread_id` with a verified `#all/<threadId>` URL, short safe title, `responsible='Candidate'` and verified deadlines. Set `application_id`, `last_stage` and latest positive inbound `positive_at` for matched positives. Leave all three null for uncertain matches. New actions are pending. Reopen completed tasks only for newer actionable mail and clear `completed_at` atomically. Never infer submission or interview dates from a positive reply.

### Gmail scan marker

1. Verify the Gmail account against Knowledge. Normalize the address with `lower(btrim(...))`. For a regular scan, acquire `follow-up:<normalized_mailbox>` with the run UUID before reading the marker. If another run holds the claim, skip the scan and report it.
2. Use the recruiting SQL connection to read the cutoff and previous marker in one query. Save the exact cutoff for this run.

   ```sql
   select date_trunc('second', statement_timestamp()) as scan_cutoff,
          (select scanned_through from private.follow_up_scans
           where mailbox = lower(btrim('<verified Gmail address>'))) as previous_cutoff;
   ```

3. Check relevant inbound mail through the cutoff, including archived mail and spam. With a marker, start one day before `previous_cutoff`. Use Gmail `after:` and `before:` with Unix seconds to keep the search window independent of time zones. Include the boundary seconds and use the message receipt time to exclude mail past the exact cutoff. With no marker, search all available relevant mail through the cutoff. Read every result page. Reuse existing tasks for mail found in the overlap and preserve any newer `positive_at` value. If the search or a required thread update is incomplete, leave the marker unchanged.
4. After all results, including unresolved matches, have been recorded and verified, advance the marker with the original cutoff. Do this even when there are no positives. Owner-requested partial or historical scans leave the marker unchanged. Verify the returned cutoff and release the claim.

   ```sql
   select private.advance_follow_up_scan('<verified Gmail address>', '<run_uuid>'::uuid,
                                         '<scan_cutoff>'::timestamptz);
   ```

The dashboard shows **Gmail checked through** below Followed up for the currently configured account. Report the covered window with the run results.


