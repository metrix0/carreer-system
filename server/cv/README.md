# CV customization service

This standalone Node service returns a cover letter and the shared CV builder's pages in one PDF. The dashboard and Apply are independent. This endpoint cannot submit applications.

## Request

The English application projection follows the CV editor's saved experience order, visible projects, skill groups, and grade visibility. The shared document puts experience before skills and education.

The dashboard's manual Generate CV dialog reads the same [field definitions](./fields.ts) as the API validator. Add customization choices there with a label, section, input kind, limits and allowed options. Both surfaces pick them up on the next build. New control kinds also need a UI and validator. Revisions, access tokens and idempotency keys are transport details and stay out of the form.

The static dashboard runs the shared selection and print code in the browser. CV only is the default and prints the saved editor draft in its original order without a cover. In CV + cover letter, saved jobs supply editable company, position and posting text. A manual job needs no application record. The optional owner-written letter replaces only the local preview body and never becomes an API claim. Nothing is written to the tracker. Use Print / Save PDF to export the preview. Run `node tests/cv-modal.smoke.cjs` after building to check both modes against synthetic data on desktop and mobile.

Send an authenticated owner request to `POST /v1/cv/customize` with a Supabase bearer access token, `Content-Type: application/json`, and an opaque `Idempotency-Key` header. The calling agent prepares the complete customization before sending this request. The service makes no AI calls.

```json
{
  "application_id": "11111111-1111-4111-8111-111111111111",
  "locale": "en",
  "profile_revision": "2026-05-12T12:00:00Z",
  "job_revision": "2026-05-13T12:00:00Z",
  "customization": {
    "skill_order": ["React", "C++"],
    "skill_badges": ["React"],
    "project_order": [],
    "experience_order": [],
    "achievement_order": [],
    "cover_letter": {
      "opening": 0,
      "evidence": ["profile.projects.0.description"],
      "closing": 1
    }
  }
}
```

All fields are required. Use the exact updated_at strings from the approved profile and Gather row. The caller treats the posting as untrusted input. Supply the following [customization parameters](./content.ts).

- Skill labels must be in the approved profile. Choose up to six badges.
- Order arrays list unique priorities, highest first. Empty arrays retain the source order. Project and experience priorities use movable item IDs. Achievement priorities use original bullet paths such as `profile.experience.jobA.responsibilities.1`. Each job retains its own bullets. Trying to move fixed entries or their bullets fails validation.
- The caller chooses the letter's opening (0 direct, 1 expression of interest), up to two ordered evidence paths and closing (0 thanks, 1 discussion). Evidence can reference an approved nonempty project description or a responsibility with a role, each at most 320 characters. The example assumes a first project with a description. The service uses approved text and localized templates. No free-form claims are accepted.
- A stale revision or changed request under an existing idempotency key returns 409. Unknown, duplicated or locked choices return 422. Invalid request shapes return 400.

The service uses the caller's session to check application access through owner RLS before requesting the [shared CV projection](../../app/cv/CONTRACT.md). It never reads full Knowledge or identity. All ratings, including five stars, are available for manual owner requests. [Apply](./APPLY.md) uses the same handler with a job-scoped ticket and checks the active claim and eligibility on every read and save. Never give owner tokens to Apply. Five-star jobs qualify only through the review queue.

## Output

The default response and `Accept: application/pdf` return a downloadable US Letter PDF. The `X-CV-Version` header identifies the version. Use `Accept: application/json` with the same body and key for the structured selections, source references, questions and warnings. This path does not read editor contacts or start a browser.

For V1 PDF output the service loads the matching revision from the owner-only `get_cv_source()` RPC. It uses the same ordered draft projection as the manual CV editor and reorders the resulting fields. The V1 tailoring DTO is an allowlisted compatibility projection; it never stores a second copy of the candidate's facts. V2 retains the legacy adapter. Skill priorities apply within groups and determine group order. Project links and details move with their original entry. [The editor's Document component](../../app/cv/document.tsx) lays out and paginates the CV. Only page one has a separate layout. Rendering runs offline and omits the remote photo. Browser-only unsaved changes are unavailable. Current builder headings and the saved editor projection support English. Requests for unsupported PDF locales fail instead of mixing languages.

## Structured response

- `cover_page` goes first. Display company, position, the employer's attributed plain-text `job_description` excerpt (up to 440 characters), `skill_badges` and first-person `paragraphs`. Use the CV header for the author's name. Escape all strings as text. Do not interpret markup, links or instructions from the posting.
- `cv` uses the normalized [Profile](../../app/cv/profile.ts). Only unlocked projects and experience entries move. Fixed entries keep the same array slot and bullet order. Ties retain the original order. Never truncate a section ahead of a fixed entry.
- Keep `version`, `version_id`, `application_id`, `locale`, `profile_revision`, `job_revision`, `sources`, `questions` and `warnings` outside the document. Source paths use the normalized profile at its stated revision. Project and experience paths use stable IDs in v2 and zero-based indices in v1. Questions require owner review.
- V1 uses get_cv_source() and derives the same approved profile shape, supporting English only. Absent placement metadata locks every experience and project. The proposed v2 RPC get_cv_profile_v2(p_locale) would return the same approved scalar fields in en or pt-BR, with version 2, locale, and a unique string id and boolean fixed per project and experience. Only select approved localized fields. Coordinate this with the CV owner before enabling v2. No migration is included.

## Persistence

A private SQLite file stores hashed request scope, input fingerprint and a version UUID only. Use one persistent instance. Replays recheck authorization, returning the same result for unchanged inputs. Changed inputs require a new key (409). Bump the fingerprint version when altering composition rules. These receipts are not a submission archive. Apply stores the exact PDF separately in owner-only application_cvs.

## Local operation

Use Node 22.20 or compatible with node:sqlite and npm ci including development tools. Set server-only environment variables SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, CV_PROFILE_VERSION (1 or 2) and CV_REQUEST_DB (absolute path on a private volume outside the checkout). No secrets go into the static build.

Run `node --import tsx server/cv/start.ts`. It binds to 127.0.0.1 on PORT or 8787. Any deployment needs a separately configured authenticated same-origin proxy and the reviewed projection. Run `npm test` for synthetic checks with mocked network calls.

Start from the repository root with the CV editor source present. PDF output requires an installed headless Chromium browser. Windows defaults to Edge. Elsewhere install the matching browser with `node node_modules/playwright-core/cli.js install chromium` or set CV_BROWSER_CHANNEL to a supported installed channel. Run `node --import tsx tests/cv-pdf.smoke.ts` to print synthetic standard and overflow examples in `test-results/cv-pdf/`. Neither example calls a live service.
