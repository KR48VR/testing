/**
 * Optional shared-results backend for footprint-survey.html / survey-app.tsx.
 *
 * The survey works with no backend at all — responses live in the visitor's
 * browser. Deploy this only if you want everyone's answers pooled into one
 * dataset. It requires no accounts and no sign-in from participants.
 *
 * Cloudflare Workers:
 *   1. wrangler init survey-api  (then replace src/index.js with this file)
 *   2. Add a KV namespace binding called SURVEY in wrangler.toml:
 *        [[kv_namespaces]]
 *        binding = "SURVEY"
 *        id = "<your namespace id>"
 *   3. wrangler deploy
 *   4. Open the survey as:  footprint-survey.html?api=https://<your-worker-url>
 *
 * To keep the aggregate to yourself, set a VIEW_PASSWORD variable on the Worker
 * (dashboard: Settings -> Variables, or `wrangler secret put VIEW_PASSWORD`).
 * Anyone can still submit; reading the responses then needs that password, and
 * the survey page offers a box for it on the Results tab.
 *
 * Contract (the survey speaks exactly these two calls):
 *   GET  /  -> 200 { "responses": [ ... ] }
 *   POST /  -> 201 { "response": { ... } }   body = one response object
 *
 * The reply deliberately omits "stream": true, so pages poll every few seconds
 * rather than subscribing: KV has no change feed for a Worker to push from.
 * For instant updates in a room, run survey-server.js on a laptop instead.
 */

const KV_KEY = 'responses';
const MAX_RESPONSES = 20000;

// Set to an array of allowed origins to lock the endpoint to your own page,
// e.g. ['https://kr48vr.github.io']. Empty means any origin may post.
const ALLOWED_ORIGINS = [];

function corsHeaders(request) {
  const origin = request.headers.get('Origin') || '';
  const allowed = ALLOWED_ORIGINS.length === 0 || ALLOWED_ORIGINS.includes(origin);
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.length === 0 ? '*' : (allowed ? origin : 'null'),
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(request, body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(request),
    },
  });
}

/** Accept only the five fields the survey needs, coerced and bounded. */
function sanitise(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const number = (value) => {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) return null;
    // Generous ceilings that still reject junk: 744 h = one full month.
    return Math.min(n, 1e6);
  };

  const streamingHours = number(raw.streamingHours);
  const flightHours = number(raw.flightHours);
  const promptCount = number(raw.promptCount);
  if (streamingHours === null || flightHours === null || promptCount === null) return null;

  const id = typeof raw.id === 'string' && raw.id.length <= 64 && /^[\w-]+$/.test(raw.id)
    ? raw.id
    : crypto.randomUUID();

  const participantId = typeof raw.participantId === 'string' && raw.participantId.length <= 64
    ? raw.participantId.replace(/[^\w-]/g, '')
    : '';

  const parsed = raw.timestamp ? Date.parse(raw.timestamp) : NaN;
  const timestamp = Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date().toISOString();

  return { id, timestamp, streamingHours, flightHours, promptCount, participantId };
}

/**
 * Submitting is always open. Reading the aggregate is what VIEW_PASSWORD guards
 * — when it is unset the endpoint behaves exactly as before.
 */
function authorised(request, env, url) {
  const expected = env.VIEW_PASSWORD || '';
  if (!expected) return true;

  const header = request.headers.get('Authorization') || '';
  // EventSource cannot set headers, so a key may also arrive in the query.
  const supplied = header.startsWith('Bearer ') ? header.slice(7) : (url.searchParams.get('key') || '');
  if (supplied.length !== expected.length) return false;

  // Constant-time compare, so a wrong guess leaks nothing through timing.
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= supplied.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

async function readAll(env) {
  const stored = await env.SURVEY.get(KV_KEY, { type: 'json' });
  return Array.isArray(stored) ? stored : [];
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    if (!env || !env.SURVEY) {
      return json(request, { error: 'KV namespace "SURVEY" is not bound' }, 500);
    }

    if (request.method === 'GET') {
      // "locked" tells the page to offer a password box rather than to report
      // the endpoint as broken.
      if (!authorised(request, env, new URL(request.url))) {
        return json(request, { error: 'Password required', locked: true }, 401);
      }
      return json(request, { responses: await readAll(env) });
    }

    if (request.method === 'POST') {
      let body;
      try {
        body = await request.json();
      } catch (e) {
        return json(request, { error: 'Body must be JSON' }, 400);
      }

      const response = sanitise(body);
      if (!response) return json(request, { error: 'Invalid response payload' }, 400);

      const responses = await readAll(env);
      if (responses.length >= MAX_RESPONSES) {
        return json(request, { error: 'Survey is full' }, 429);
      }
      if (responses.some((r) => r.id === response.id)) {
        // Idempotent: a retried submit must not duplicate the row.
        return json(request, { response }, 200);
      }

      responses.push(response);
      await env.SURVEY.put(KV_KEY, JSON.stringify(responses));
      return json(request, { response }, 201);
    }

    return json(request, { error: 'Method not allowed' }, 405);
  },
};
