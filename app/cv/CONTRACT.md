# CV editor integration

The dashboard can link to `/cv` when enabled. Keep the dashboard button disabled until the owner approves wiring. The optional route `/cv?application_id=<uuid>` accepts a single hyphenated UUID. Duplicate or malformed IDs show a warning. Valid IDs currently have no effect on the data. Future tailoring must verify application access separately before use.

The static export includes a public loading shell. After owner session initialization the editor calls `public.get_cv_source()`. The owner-only projection contains the canonical CV-related fields and a revision; it excludes private identity, raw source documents and unrelated Knowledge. There is no fallback.

Both EN and PT read the same ordinary Knowledge fields, in array order. The CV and website have only numerical row/skill caps in Knowledge's `cv_usage.limits`; the first N current entries are rendered (skill category caps are stored with each category; the website experience intro has an explicit independent range), and zero hides a section. Permanent content edits and reordering happen in Knowledge using its checked field-update RPC. The CV editor shows editable, tagged copies of the projected fields for the current draft. Draft edits are kept in memory and included when printing or saving that draft as a PDF. Summary, headline and skill categories are ordered lists. Translations are keyed by individual source text fingerprint so they survive reordering and naturally invalidate after source edits. Inline CV/Website badges are calculated from the current projections. Historical documents and source/verification metadata must not be stored in Knowledge. Photos, flags and footer labels remain local. Summary accepts Markdown with raw HTML and image embeds disabled. Only absolute HTTP(S) links are clickable. The default photo uses the portfolio site's public portrait with no referrer. Local photo replacements stay in browser memory. Each preview section starts a new 816 × 1056 CSS pixel Letter sheet. Overflow continues on more sheets at the same scale.

The original `get_cv_profile()` RPC and `parseProfile` remain separate and do not gain contact fields. Never return raw saved CV text, notes, private application answers, identity, pay or declarations. Treat unknown fields as private.

## Database setup

Apply the repository migrations in timestamp order, including canonical_cv_source_and_usage, retire_duplicate_cv_writer and knowledge_publication_limits. They depend on the existing confirmed-owner check, private schema usage and encrypted Candidate Knowledge. The canonical migration consolidates existing profile wording into Knowledge; it does not modify recruiting records. The synthetic isolation tests use `tests/sql/cv.sql` and `tests/sql/cv-knowledge.sql` and roll back.


