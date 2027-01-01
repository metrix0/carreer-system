# CV editor integration

The dashboard can link to `/cv` when enabled. Keep the dashboard button disabled until the owner approves wiring. The optional route `/cv?application_id=<uuid>` accepts a single hyphenated UUID. Duplicate or malformed IDs show a warning. Valid IDs currently have no effect on the data. Future tailoring must verify application access separately before use.

The static export includes a public loading shell. After owner session initialization the editor calls `public.get_cv_source()`. The owner-only projection contains the canonical CV-related fields and a revision; it excludes private identity, raw source documents and unrelated Knowledge. There is no fallback.

Both EN and PT read the same ordinary Knowledge fields. `public.save_cv_source(p_expected,p_changes)` atomically updates those fields with a revision check. CV edits write the actual facts, and removing or reordering items only changes presentation references in `cv_usage`. Source-fingerprinted translations preserve localized presentation without creating independent evidence; changing a canonical value invalidates its old translation. Knowledge displays inline CV badges only on fields actually used in either language. Historical CV documents are retained only for provenance. Photos, flags and footer labels remain local. Summary accepts Markdown with raw HTML and image embeds disabled. Only absolute HTTP(S) links are clickable. The default photo uses the portfolio site's public portrait with no referrer. Local photo replacements stay in browser memory. Each preview section starts a new 816 × 1056 CSS pixel Letter sheet. Overflow continues on more sheets at the same scale.

The original `get_cv_profile()` RPC and `parseProfile` remain separate and do not gain contact fields. Never return raw saved CV text, notes, private application answers, identity, pay or declarations. Treat unknown fields as private.

## Database setup

Apply the repository migrations in timestamp order, including canonical_cv_source_and_usage and retire_duplicate_cv_writer. They depend on the existing confirmed-owner check, private schema usage and encrypted Candidate Knowledge. The canonical migration consolidates existing profile wording into Knowledge; it does not modify recruiting records. The synthetic isolation tests use `tests/sql/cv.sql` and `tests/sql/cv-knowledge.sql` and roll back.
