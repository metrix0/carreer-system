# Career Radar

A private workspace for tracking job opportunities, applications and positive replies.

## Recruiting tracker

**Gather** and **Apply** share one row per job. **Followed up** links positive replies to that job. **Knowledge** stores search criteria, candidate facts and reusable answers.

- [Agent instructions](AGENTS.md) — tasks, permissions and handoffs
- [Tracker reference](docs/tracker.md) — Supabase records, claims and portal sessions
- [CV customization](server/cv/README.md) · [Generating a CV during Apply](server/cv/APPLY.md)

**Fictional example.** Add a Software Engineer posting at Example Studio in Gather. Record an application to that posting in Apply. If the team replies with an interview invitation, link that reply to the same record in Followed Up.

## Development

Use Node.js 22.20 or compatible. Before starting local development, copy [.env.example](.env.example) to `.env.local` and set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` for a dedicated test Supabase project. Use fictional job and candidate records.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Before publishing, run `npm run typecheck`, `npm test` and `npm run build`.

Next.js exports the dashboard to `out/`. Vercel deploys from Git. See the [database schema](supabase/schema.sql) and [migrations](supabase/migrations/).
