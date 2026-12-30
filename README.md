# Career Radar

A private workspace for tracking job opportunities, applications and positive replies.

[Dashboard](https://carreer.johnvitor.com/) · [Knowledge](https://carreer.johnvitor.com/knowledge) · [CV editor](https://carreer.johnvitor.com/cv)

## Recruiting tracker

**Gather** and **Apply** share one row per job. **Followed up** links positive replies to that job. **Knowledge** stores search criteria, candidate facts and reusable answers.

- [Agent instructions](AGENTS.md) — tasks, permissions and handoffs
- [Tracker reference](docs/tracker.md) — Supabase records, claims and portal sessions
- [CV customization](server/cv/README.md) · [Generating a CV during Apply](server/cv/APPLY.md)

## Development

Use Node.js 22.20 or compatible for the full test suite. Local development uses the configured [Supabase project](lib/supabase.ts) by default. To use a test project, copy [.env.example](.env.example) to `.env.local` and set its URL and publishable key. Keep privileged keys out of the client.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Before publishing, run `npm run typecheck`, `npm test` and `npm run build`.

Next.js exports the dashboard to `out/`. Vercel deploys from Git. See the [database schema](supabase/schema.sql) and [migrations](supabase/migrations/).
