# CV customization service

This standalone Node service produces structured content for a future renderer. The dashboard, Apply, HTML, PDF, and the database schema are unchanged. No application submission is possible through this endpoint.

## Request

Send an authenticated owner request to `POST /v1/cv/customize` with a Supabase bearer access token, `Content-Type: application/json`, and an opaque `Idempotency-Key` header. The JSON body has exactly two fields.

```json
{"application_id":"11111111-1111-4111-8111-111111111111","locale":"en"}
```

The service uses the caller's session to check application access through owner RLS before requesting the [shared CV projection](../../app/cv/CONTRACT.md). It never reads full Knowledge or identity. All ratings, including five stars, are available for manual owner requests. There is no automated entry point or caller-supplied mode. Do not give owner tokens to Apply. A future agent path needs separate authentication, a current claim, and a fresh check against private.apply_queue before generation and on replay. Unrated and five-star jobs are excluded from that queue.

## Renderer contract

- `cover_page` goes first. Display company, position, the employer's attributed plain-text `job_description` excerpt (up to 440 characters), `skill_badges` and first-person `paragraphs`. Use the CV header for the author's name. Escape all strings as text. Do not interpret markup, links or instructions from the posting.
- `cv` uses the normalized [Profile](../../app/cv/profile.ts). Only unlocked projects and experience entries move. Fixed entries keep the same array slot and bullet order. Ties retain the original order. Never truncate a section ahead of a fixed entry.
- Keep `version`, `version_id`, `application_id`, `locale`, `profile_revision`, `job_revision`, `sources`, `questions` and `warnings` outside the document. Source paths use the normalized profile at its stated revision. Project and experience paths use stable IDs in v2 and zero-based indices in v1. Questions require owner review.
- V1 uses get_cv_profile() and supports English only. Absent placement metadata locks every experience and project. The proposed v2 RPC get_cv_profile_v2(p_locale) would return the same approved scalar fields in en or pt-BR, with version 2, locale, and a unique string id and boolean fixed per project and experience. Only select approved localized fields. Coordinate this with the CV owner before enabling v2. No migration is included.

## Model and persistence

The model composes a constrained letter by choosing an opening, up to two supporting examples and a closing. The server inserts approved text and matched skills. The model receives the locale, matched skill names and up to eight relevant approved description or responsibility strings. Those strings may identify an employer or person. Review the endpoint and data sharing before using real records. The model receives no raw job text, profile headers, source IDs or credentials. Arbitrary model prose and unrecognized evidence IDs are rejected.

A private SQLite file stores hashed request scope, input fingerprint, a version UUID and numeric sentence choices only. Use one persistent instance. Replays recheck authorization, returning the same result for unchanged inputs. Changed inputs require a new key (409). Bump the fingerprint version when altering composition rules. These receipts are not a submission archive. If Apply is integrated later, preserve the exact document used separately with the verified submission.

## Local operation

Use Node 22.20 or compatible with node:sqlite and npm ci including development tools. Set server-only environment variables SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, CV_PROFILE_VERSION (1 or 2), CV_REQUEST_DB (absolute path on a private volume outside the checkout), CV_MODEL_ENDPOINT (full chat completions endpoint), CV_MODEL and optionally CV_MODEL_KEY. Use a loopback endpoint for local testing. No secrets go into the static build.

Run `node --import tsx server/cv/start.ts`. It binds to 127.0.0.1 on PORT or 8787. Any deployment needs a separately configured authenticated same-origin proxy and the reviewed projection. Run `npm test` for synthetic checks with mocked network calls.
