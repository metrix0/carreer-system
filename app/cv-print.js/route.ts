import { compile } from '../../server/cv/assets';

// Only the shared print component and styles are exported. The dashboard
// passes the owner's draft to the frame in memory after authentication.
export const dynamic = 'force-static';

export async function GET() {
  const { js, css } = await compile();
  return new Response(js + '\n;document.head.appendChild(document.createElement("style")).textContent=' +
    JSON.stringify(css) + ';', { headers: { 'Content-Type': 'text/javascript; charset=utf-8' } });
}
