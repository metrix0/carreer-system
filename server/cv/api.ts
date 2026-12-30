import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { applicationContext } from '../../app/cv/profile';
import { approvedProfile, Failure, type Locale } from './profile';
import { customize, type Job } from './content';

export type Reader = {
  owner: string;
  getJob(id: string): Promise<Job | null>;
  getProfile(locale: Locale): Promise<unknown>;
};
export type Dependencies = {
  authenticate(token: string): Promise<Reader>;
};

function hash(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

type Receipt = { fingerprint: string; version_id: string };

// The old plan column stays empty for compatibility with existing receipt files.
export function createApi(path: string, deps: Dependencies) {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS cv_requests (
      scope TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, version_id TEXT UNIQUE NOT NULL, plan TEXT NOT NULL
    ) STRICT`);
  const lookup = db.prepare('SELECT fingerprint, version_id FROM cv_requests WHERE scope = ?');
  const insert = db.prepare("INSERT INTO cv_requests VALUES (?, ?, ?, '[]') ON CONFLICT(scope) DO NOTHING");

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
    if (!body || Object.keys(body).sort().join() !== 'application_id,customization,job_revision,locale,profile_revision' ||
        typeof body.profile_revision !== 'string' || typeof body.job_revision !== 'string' ||
        typeof body.application_id !== 'string' || !['en', 'pt-BR'].includes(body.locale)) {
      throw new Failure(400, 'invalid_request');
    }
    const { id } = applicationContext([body.application_id]);
    if (!id) throw new Failure(400, 'invalid_application_id');
    const locale: Locale = body.locale;
    const reader = await deps.authenticate(bearer[1]);

    // Authorize every request, including retries, before loading the approved profile.
    const job = await reader.getJob(id);
    if (!job || job.id !== id) throw new Failure(404, 'job_not_found');
    const profile = approvedProfile(await reader.getProfile(locale), locale);
    if (profile.cv.updatedAt !== body.profile_revision || job.updated_at !== body.job_revision) {
      throw new Failure(409, 'inputs_changed');
    }
    const { content, parameters } = customize(profile, job, locale, body.customization);
    const scope = hash([reader.owner, key]);
    const fingerprint = hash(['cv-v2', locale, job, profile, parameters]);
    // The unique scope determines the winning version even across concurrent requests.
    insert.run(scope, fingerprint, randomUUID());
    const receipt = lookup.get(scope) as Receipt;
    if (receipt.fingerprint !== fingerprint) throw new Failure(409, 'new_key_required');
    return {
      version: 1, version_id: receipt.version_id, application_id: id, locale,
      profile_revision: profile.cv.updatedAt, job_revision: job.updated_at,
      ...content,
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
