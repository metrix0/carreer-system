# CV editor integration

The dashboard can link to `/cv` when enabled. Keep the dashboard button disabled until the owner approves wiring. The optional route `/cv?application_id=<uuid>` accepts a single hyphenated UUID. Duplicate or malformed IDs show a warning. Valid IDs currently have no effect on the data. Future tailoring must verify application access separately before use.

The static export includes a public loading shell. After owner session initialization the editor calls `public.get_cv_canonical()`. The owner-only projection contains the canonical CV-related fields and a revision; it excludes private identity, raw source documents and unrelated Knowledge. There is no fallback.

Both EN and PT read the same ordinary Knowledge fields. `public.save_cv_canonical(p_expected,p_changes)` atomically updates only those fields with a revision check. Headline and professional summary have localized wording; work, project and education translations are fields on the original record. Contact, dates, skills and academic results are shared facts. Removing a history row from CV marks it excluded without deleting its Knowledge record. Save shared list edits in one language at a time. Photos, flags and footer labels remain local. Knowledge displays a CV badge on its regular editable entries, not additional CV cards. Historical CV documents are retained only for provenance. Summary accepts Markdown with raw HTML and image embeds disabled. Only absolute HTTP(S) links are clickable. The default photo uses the portfolio site's public portrait with no referrer. Local photo replacements stay in browser memory. Each preview section starts a new 816 × 1056 CSS pixel Letter sheet. Overflow continues on more sheets at the same scale.

The original `get_cv_profile()` RPC and `parseProfile` remain separate and do not gain contact fields. Never return raw saved CV text, notes, private application answers, identity, pay or declarations. Treat unknown fields as private.

## Database setup

Apply the repository migrations in timestamp order, including canonical_cv_fields. They depend on the existing confirmed-owner check, private schema usage and encrypted Candidate Knowledge. The canonical migration consolidates existing profile wording into Knowledge; it does not modify recruiting records. The synthetic isolation test runs in an empty disposable database with `psql -X -f tests/sql/cv.sql` and rolls back.
