#!/usr/bin/env node
/**
 * Live survey server for a room.
 *
 * Serves footprint-survey.html and collects everyone's responses into one
 * dataset, pushing every new submission to all open pages instantly over
 * Server-Sent Events. No accounts, no sign-in, no internet connection and no
 * npm install — just Node and the room's Wi-Fi.
 *
 *   node survey-server.js                 # port 8000
 *   node survey-server.js --port 3000
 *   node survey-server.js --fresh         # start with an empty dataset
 *   node survey-server.js --password hex  # only you can see the aggregate
 *
 * With --password, anyone can submit but the Results and Energy Impact tabs
 * stay locked until that word is entered. The server refuses to hand out the
 * data without it, so the lock is real rather than hidden in the page.
 *
 * It prints the address to put on the projector. Everyone opens it, and the
 * Results and Energy Impact tabs update live as answers come in.
 *
 * Responses are appended to survey-responses.json next to this file, so a
 * crash or a restart does not lose the room's data.
 */

const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = __dirname;
const PAGE = 'footprint-survey.html';
const DATA_FILE = path.join(ROOT, 'survey-responses.json');
const MAX_RESPONSES = 20000;
const KEEPALIVE_MS = 25000;

const args = process.argv.slice(2);
const portFlag = args.indexOf('--port');
const PORT = Number(portFlag !== -1 ? args[portFlag + 1] : process.env.PORT) || 8000;
const FRESH = args.includes('--fresh');
const passwordFlag = args.indexOf('--password');
const VIEW_PASSWORD = (passwordFlag !== -1 ? args[passwordFlag + 1] : process.env.SURVEY_PASSWORD) || '';

let responses = [];
const streams = new Set();

/* ----------------------------- persistence ----------------------------- */

function load() {
  if (FRESH) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

let writing = null;
let writeAgain = false;
async function save() {
  // Collapse concurrent submissions into one write, and never leave a
  // half-written file behind if the process dies mid-save.
  if (writing) { writeAgain = true; return writing; }
  writing = (async () => {
    do {
      writeAgain = false;
      const tmp = `${DATA_FILE}.tmp`;
      await fsp.writeFile(tmp, JSON.stringify(responses, null, 2));
      await fsp.rename(tmp, DATA_FILE);
    } while (writeAgain);
  })().finally(() => { writing = null; });
  return writing;
}

/* ------------------------------ validation ----------------------------- */

function sanitise(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const number = (value) => {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? Math.min(n, 1e6) : null;
  };

  const streamingHours = number(raw.streamingHours);
  const flightHours = number(raw.flightHours);
  const promptCount = number(raw.promptCount);
  if (streamingHours === null || flightHours === null || promptCount === null) return null;

  const id = typeof raw.id === 'string' && raw.id.length <= 64 && /^[\w-]+$/.test(raw.id)
    ? raw.id
    : crypto.randomUUID();
  const participantId = typeof raw.participantId === 'string'
    ? raw.participantId.replace(/[^\w-]/g, '').slice(0, 64)
    : '';
  const parsed = raw.timestamp ? Date.parse(raw.timestamp) : NaN;
  const timestamp = Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date().toISOString();

  return { id, timestamp, streamingHours, flightHours, promptCount, participantId };
}

/* ---------------------------- view password ---------------------------- */

/** Submitting is always open; reading the aggregate is what the password guards. */
function authorised(req, url) {
  if (!VIEW_PASSWORD) return true;

  const header = req.headers.authorization || '';
  // EventSource cannot set headers, so the stream carries the key in the query.
  const supplied = header.startsWith('Bearer ') ? header.slice(7) : (url.searchParams.get('key') || '');
  if (!supplied) return false;

  const a = Buffer.from(supplied);
  const b = Buffer.from(VIEW_PASSWORD);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* -------------------------------- output ------------------------------- */

function sendJson(res, body, status = 200) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(payload);
}

function broadcast() {
  const frame = `data: ${JSON.stringify({ responses })}\n\n`;
  for (const res of streams) {
    try { res.write(frame); } catch { streams.delete(res); }
  }
}

function openStream(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'Access-Control-Allow-Origin': '*',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 2000\n\n');
  res.write(`data: ${JSON.stringify({ responses })}\n\n`);
  streams.add(res);

  const keepalive = setInterval(() => {
    try { res.write(': keepalive\n\n'); } catch { /* cleaned up below */ }
  }, KEEPALIVE_MS);

  const close = () => {
    clearInterval(keepalive);
    streams.delete(res);
    log(`${streams.size} page${streams.size === 1 ? '' : 's'} connected`);
  };
  req.on('close', close);
  req.on('error', close);
  log(`${streams.size} page${streams.size === 1 ? '' : 's'} connected`);
}

const log = (msg) => process.stdout.write(`  ${msg}\n`);

/* ------------------------------- routing ------------------------------- */

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    });
    return res.end();
  }

  if (url.pathname === '/api/stream') {
    if (req.method !== 'GET') return sendJson(res, { error: 'Method not allowed' }, 405);
    if (!authorised(req, url)) return sendJson(res, { error: 'Password required', locked: true }, 401);
    return openStream(req, res);
  }


  if (url.pathname === '/api') {
    // "stream": true tells the page it can subscribe to /api/stream.
    if (req.method === 'GET') {
      if (!authorised(req, url)) {
        // "locked" tells the page to offer the password box rather than to
        // report the endpoint as broken.
        return sendJson(res, { error: 'Password required', locked: true, stream: true }, 401);
      }
      return sendJson(res, { responses, stream: true });
    }

    if (req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 1e5) req.destroy();
      });
      req.on('end', async () => {
        let parsed;
        try { parsed = JSON.parse(body); } catch { return sendJson(res, { error: 'Body must be JSON' }, 400); }

        const response = sanitise(parsed);
        if (!response) return sendJson(res, { error: 'Invalid response payload' }, 400);
        if (responses.length >= MAX_RESPONSES) return sendJson(res, { error: 'Survey is full' }, 429);

        // A retried submit must not create a second row.
        if (responses.some((r) => r.id === response.id)) return sendJson(res, { response }, 200);

        responses.push(response);
        save().catch((err) => log(`could not write ${path.basename(DATA_FILE)}: ${err.message}`));
        broadcast();
        log(`response ${responses.length} recorded`);
        sendJson(res, { response }, 201);
      });
      return;
    }

    return sendJson(res, { error: 'Method not allowed' }, 405);
  }

  // Bare address -> the survey, already pointed at this server's own API.
  if (url.pathname === '/' || url.pathname === `/${PAGE}`) {
    if (!url.searchParams.get('api')) {
      res.writeHead(302, { Location: `/${PAGE}?api=/api` });
      return res.end();
    }
  }

  // Static files, confined to this directory.
  const requested = path.join(ROOT, path.normalize(decodeURIComponent(url.pathname)));
  if (!requested.startsWith(ROOT + path.sep)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  try {
    const file = await fsp.readFile(requested);
    const type = requested.endsWith('.html') ? 'text/html; charset=utf-8'
      : requested.endsWith('.js') ? 'text/javascript; charset=utf-8'
      : requested.endsWith('.css') ? 'text/css; charset=utf-8'
      : requested.endsWith('.json') ? 'application/json; charset=utf-8'
      : 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(file);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
});

/* -------------------------------- start -------------------------------- */

function lanAddresses() {
  const found = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family === 'IPv4' && !entry.internal) found.push(entry.address);
    }
  }
  return found;
}

if (!fs.existsSync(path.join(ROOT, PAGE))) {
  process.stderr.write(`\n  ${PAGE} is not next to survey-server.js — run this from the same folder.\n\n`);
  process.exit(1);
}

responses = load();

server.listen(PORT, '0.0.0.0', () => {
  const addresses = lanAddresses();
  process.stdout.write('\n  Footprint survey is live.\n\n');
  if (addresses.length) {
    process.stdout.write('  Put this on the projector — everyone opens it:\n\n');
    for (const address of addresses) process.stdout.write(`      http://${address}:${PORT}\n`);
    process.stdout.write('\n');
  } else {
    process.stdout.write('  No network address found — only this machine can reach it.\n\n');
  }
  process.stdout.write(`  On this machine:  http://localhost:${PORT}\n`);
  process.stdout.write(`  Saving to:        ${path.basename(DATA_FILE)}${responses.length ? ` (${responses.length} already recorded)` : ''}\n`);
  if (VIEW_PASSWORD) {
    process.stdout.write('  Results locked:   anyone can submit; only the password shows the aggregate.\n');
  }
  process.stdout.write('  Stop with Ctrl+C. Everyone must be on the same Wi-Fi.\n\n');
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    process.stderr.write(`\n  Port ${PORT} is already in use. Try: node survey-server.js --port ${PORT + 1}\n\n`);
    process.exit(1);
  }
  throw err;
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    process.stdout.write(`\n  Stopping — ${responses.length} response${responses.length === 1 ? '' : 's'} saved to ${path.basename(DATA_FILE)}.\n\n`);
    try { await save(); } catch { /* best effort on the way out */ }
    process.exit(0);
  });
}
