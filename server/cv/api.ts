import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { applicationContext } from '../../app/cv/profile';
import { approvedProfile, Failure, type Locale } from './profile';
import { prepare, validatePlan, type Job, type LetterInput, type Plan } from './content';

export type Reader = {
  owner: string;
  getJob(id: string): Promise<Job | null>;
  getProfile(locale: Locale): Promise<unknown>;
};
export type Dependencies = {
  authenticate(token: string): Promise<Reader>;
  write(input: LetterInput): Promise<unknown>;
};

function hash(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

type Receipt = { fingerprint: string; version_id: string; plan: string };

// Keep only the composition choices, never another copy of the candidate's data.
export function createApi(path: string, deps: Dependencies) {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS cv_requests (
      scope TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, version_id TEXT UNIQUE NOT NULL, plan TEXT NOT NULL
    ) STRICT`);
  const lookup = db.prepare('SELECT fingerprint, version_id, plan FROM cv_requests WHERE scope = ?');
  const insert = db.prepare('INSERT INTO cv_requests VALUES (?, ?, ?, ?) ON CONFLICT(scope) DO NOTHING');
  const pending = new Map<string, Promise<Plan>>();

  async function execute(request: Request) {
    if (new URL(request.url).pathname !== '/v1/cv/customize') throw new Failure(404, 'not_found');
    if (request.method !== 'POST') throw new Failure(405, 'post_required');
    const bearer = /^Bearer ([^\s]+)$/i.exec(request.headers.get('authorization') ?? '');
    if (!bearer) throw new Failure(401, 'sign_in_required');
    const key = request.headers.get('idempotency-key');
    if (!key || !/^[a-zA-Z0-9._:-]{1,128}$/.test(key)) throw new Failure(400, 'invalid_key');
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
      throw new Failure(415, 'json_required');
    }
    const body = await request.json().catch(() => null);
    if (!body || Object.keys(body).sort().join() !== 'application_id,locale' ||
        typeof body.application_id !== 'string' || !['en', 'pt-BR'].includes(body.locale)) {
      throw new Failure(400, 'invalid_request');
    }
    const { id } = applicationContext([body.application_id]);
    if (!id) throw new Failure(400, 'invalid_application_id');
    const locale: Locale = body.locale;
    const reader = await deps.authenticate(bearer[1]);

    async function snapshot(applicationId: string) {
      // Access must be rechecked even on replay. Never read the profile for a missing or hidden job.
      const job = await reader.getJob(applicationId);
      if (!job || job.id !== applicationId) throw new Failure(404, 'job_not_found');
      const profile = approvedProfile(await reader.getProfile(locale), locale);
      return { job, profile, fingerprint: hash(['cv-v1', locale, job, profile]) };
    }

    const { job, profile, fingerprint } = await snapshot(id);
    const scope = hash([reader.owner, key]);
    const { input, compose } = prepare(profile, job, locale);
    let receipt = lookup.get(scope) as Receipt | undefined;
    if (!receipt) {
      const lock = scope + fingerprint;
      let flight = pending.get(lock);
      if (!flight) {
        flight = deps.write(input).then(value => validatePlan(value, input));
        pending.set(lock, flight);
      }
      try {
        const plan = await flight;
        if ((await snapshot(id)).fingerprint !== fingerprint) throw new Failure(409, 'inputs_changed');
        insert.run(scope, fingerprint, randomUUID(), JSON.stringify(plan));
        receipt = lookup.get(scope) as Receipt;
      } finally {
        if (pending.get(lock) === flight) pending.delete(lock);
      }
    }
    if (receipt.fingerprint !== fingerprint) throw new Failure(409, 'new_key_required');
    const plan = validatePlan(JSON.parse(receipt.plan), input);
    return {
      version: 1, version_id: receipt.version_id, application_id: id, locale,
      profile_revision: profile.cv.updatedAt, job_revision: job.updated_at,
      ...compose(plan),
    };
  }

  return {
    close: () => db.close(),
    async handle(request: Request) {
      const headers = { 'Cache-Control': 'private, no-store' };
      try {
        return Response.json(await execute(request), { headers });
      } catch (error) {
        const failure = error instanceof Failure ? error : new Failure(503, 'customization_unavailable');
        return Response.json({ error: failure.message }, { status: failure.status, headers });
      }
    },
  };
}
