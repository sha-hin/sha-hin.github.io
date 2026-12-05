// First-party path for Umami Cloud, so visits from browsers with ad blockers are counted.
//
//   GET  /a.js  the Umami tracker, with its event path renamed to /e
//   POST /e     forwarded to https://gateway.umami.is/api/send (where the tracker itself sends
//               events), with the visitor's IP, user agent
//               and Cloudflare's location, so Umami sees the visitor and not this Worker
//
// Only pages on the origins below may send events through it.

const SCRIPT = 'https://cloud.umami.is/script.js';
const SEND = 'https://gateway.umami.is/api/send';
const ORIGINS = new Set(['https://sha-hin.dev', 'https://sha-hin.github.io']);
const SCRIPT_TTL = 3600; // seconds the tracker is cached at the edge and in browsers

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/a.js' && request.method === 'GET') return script(request, ctx);
    if (url.pathname === '/e') {
      if (request.method === 'OPTIONS') return preflight(request);
      if (request.method === 'POST') return send(request);
    }
    return new Response('Not Found', { status: 404 });
  },
};

async function script(request, ctx) {
  const cache = caches.default;
  const key = new Request(new URL('/a.js', request.url).toString());
  const cached = await cache.match(key);
  if (cached) return cached;

  const upstream = await fetch(SCRIPT);
  if (!upstream.ok) {
    console.error(`umami script: ${upstream.status}`);
    return new Response('/* tracker unavailable */', { status: 502, headers: { 'Content-Type': 'application/javascript' } });
  }
  const text = await upstream.text();
  if (!text.includes('/api/send')) {
    // Umami changed its tracker: serving it unchanged would send events to a blocked path.
    console.error('umami script: "/api/send" not found, not rewriting');
    return new Response('/* tracker changed */', { status: 502, headers: { 'Content-Type': 'application/javascript' } });
  }
  const response = new Response(text.replaceAll('/api/send', '/e'), {
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': `public, max-age=${SCRIPT_TTL}`,
    },
  });
  ctx.waitUntil(cache.put(key, response.clone()));
  return response;
}

function corsHeaders(request) {
  const origin = request.headers.get('Origin') || '';
  if (!ORIGINS.has(origin)) return null;
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': request.headers.get('Access-Control-Request-Headers') || 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function preflight(request) {
  const cors = corsHeaders(request);
  if (!cors) return new Response(null, { status: 403 });
  return new Response(null, { status: 204, headers: cors });
}

async function send(request) {
  const cors = corsHeaders(request);
  if (!cors) return new Response('Forbidden', { status: 403 });

  const ip = request.headers.get('CF-Connecting-IP') || '';
  const headers = new Headers({
    'Content-Type': request.headers.get('Content-Type') || 'application/json',
    'User-Agent': request.headers.get('User-Agent') || '',
    'X-Forwarded-For': ip,
    'X-Real-IP': ip,
  });
  for (const name of ['Accept', 'Accept-Language', 'Origin', 'Referer', 'Sec-CH-UA', 'Sec-CH-UA-Mobile', 'Sec-CH-UA-Platform', 'Sec-Fetch-Site', 'Sec-Fetch-Mode', 'Sec-Fetch-Dest', 'x-umami-cache', 'x-umami-website-id', 'x-umami-hostname']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const cf = request.cf || {};
  if (cf.country) headers.set('CF-IPCountry', cf.country);
  if (cf.regionCode) headers.set('CF-RegionCode', cf.regionCode);
  if (cf.city) headers.set('CF-IPCity', cf.city);

  let upstream;
  try {
    upstream = await fetch(SEND, { method: 'POST', headers, body: await request.text() });
  } catch (err) {
    console.error(`umami send: ${err}`);
    return new Response('Bad Gateway', { status: 502, headers: cors });
  }
  const text = await upstream.text();
  if (!upstream.ok) console.error(`umami send: ${upstream.status}`);
  // Umami answers 200 {"beep":"boop"} to traffic it ignores, such as bots.
  else if (text.includes('beep')) console.log(`umami ignored a visit: ${headers.get('User-Agent')}`);
  return new Response(text, {
    status: upstream.status,
    headers: { ...cors, 'Content-Type': upstream.headers.get('Content-Type') || 'text/plain' },
  });
}
