import { createServer } from 'node:http';
import { isAbsolute, relative } from 'node:path';
import { createApi } from './api';
import { authenticateOwner, letterWriter } from './adapters';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error('Missing server setting ' + name);
  return value;
}

const path = required('CV_REQUEST_DB');
if (!isAbsolute(path) || !relative(process.cwd(), path).startsWith('..')) {
  throw new Error('Choose a private persistent database path outside the checkout');
}
const version = required('CV_PROFILE_VERSION');
if (version !== '1' && version !== '2') throw new Error('Unsupported CV profile version');
const api = createApi(path, {
  authenticate: authenticateOwner(required('SUPABASE_URL'), required('SUPABASE_PUBLISHABLE_KEY'), Number(version) as 1 | 2),
  write: letterWriter(required('CV_MODEL_ENDPOINT'), required('CV_MODEL'), process.env.CV_MODEL_KEY),
});

createServer(async (req, res) => {
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 2048) { res.writeHead(413).end(); return; }
      chunks.push(chunk);
    }
    const headers = new Headers();
    for (const key of ['authorization', 'content-type', 'idempotency-key']) {
      const value = req.headers[key];
      if (typeof value === 'string') headers.set(key, value);
    }
    const response = await api.handle(new Request('http://localhost' + req.url, {
      method: req.method, headers, body: req.method === 'POST' ? Buffer.concat(chunks) : undefined,
    }));
    res.writeHead(response.status, Object.fromEntries(response.headers)).end(await response.text());
  } catch {
    res.writeHead(400).end();
  }
}).listen(Number(process.env.PORT || 8787), '127.0.0.1');
