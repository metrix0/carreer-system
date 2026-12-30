# Apply CV requests

Use the Node version and browser setup in [Local operation](./README.md#local-operation). Under the active job claim, recheck the appropriate [Apply queue](../../AGENTS.md#3-apply). Request a private ticket through the recruiting SQL connection.

```sql
select private.issue_cv_ticket('<application_uuid>', '<run_uuid>');
```

Never use an owner access token. A ticket lasts at most five minutes. The job, profile and claim must still match at save time.

From the repository root run `node --import tsx scripts/apply-cv.ts`. Supply UTF-8 JSON via stdin only. Build the input in memory. Never put a live ticket in shell history or files. Use the real job ID, ticket and validated selections in place of these placeholders.

```json
{
  "application_id": "11111111-1111-4111-8111-111111111111",
  "ticket": "<single-job ticket>",
  "locale": "en",
  "include_cover": false,
  "customization": {
    "skill_order": ["React"],
    "skill_badges": [],
    "project_order": [],
    "experience_order": [],
    "achievement_order": [],
    "cover_letter": {"opening": 0, "evidence": [], "closing": 0}
  }
}
```

Select priorities using the role requirements and the confirmed skill labels from Candidate Knowledge. Follow the [API field restrictions](./README.md#request). Use a CV alone unless the employer requests a combined document. Only English is currently supported by the API PDF renderer. Escalate unsupported locales.

The runner calls the local `POST /v1/cv/customize` handler with job and profile revisions from the scoped exchange. It checks the structured and PDF version IDs and stores the exact bytes, consuming the ticket. The output includes `file`, `version`, `reviewUrl`, `warnings` and `questions`. The owner link requires a signed-in dashboard session. Never give that link to an employer.

On an interrupted run check existing version metadata for the job in `public.application_cvs` before requesting another ticket. Remove the temporary PDF after the upload completes. Never infer a successful upload or submission from a saved file. Follow the owner handoff rules for every five-star opening.
