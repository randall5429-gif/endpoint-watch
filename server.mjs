import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { performance } from 'node:perf_hooks';
import { openHistory } from './history.mjs';

const HISTORY_LENGTH = 24;
const TIMEOUT_MS = 5_000;

function readInteger(raw, fallback, name, min, max) {
  const value = raw === undefined ? fallback : Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer from ${min} to ${max}.`);
  }
  return value;
}

function readTargets(raw, port) {
  if (!raw?.trim()) {
    return [{ name: 'Local dashboard', url: `http://127.0.0.1:${port}/healthz` }];
  }

  let targets;
  try {
    targets = JSON.parse(raw);
  } catch {
    throw new Error('WATCH_TARGETS must be a JSON array.');
  }
  if (!Array.isArray(targets) || targets.length === 0) {
    throw new Error('WATCH_TARGETS must contain at least one endpoint.');
  }

  return targets.map((target, index) => {
    if (typeof target?.name !== 'string' || !target.name.trim()) {
      throw new Error(`WATCH_TARGETS item ${index + 1} requires a name.`);
    }
    const url = typeof target.url === 'string' ? URL.parse(target.url) : null;
    if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
      throw new Error(`WATCH_TARGETS item ${index + 1} requires an HTTP or HTTPS URL without user credentials.`);
    }
    return { name: target.name.trim(), url };
  });
}

async function checkEndpoint(url, signal) {
  const checkedAt = new Date().toISOString();
  const start = performance.now();
  try {
    const response = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
    });
    const latencyMs = Math.round(performance.now() - start);
    await response.body?.cancel().catch(() => {});
    return {
      checkedAt,
      up: response.ok,
      statusCode: response.status,
      latencyMs,
      error: null,
    };
  } catch (error) {
    return {
      checkedAt,
      up: false,
      statusCode: null,
      latencyMs: null,
      error: error.name === 'TimeoutError' ? 'Timed out' : 'Connection failed',
    };
  }
}

function send(response, status, type, body) {
  response.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(body);
}

function sendJson(response, status, body) {
  send(response, status, 'application/json; charset=utf-8', JSON.stringify(body));
}

const port = readInteger(process.env.PORT, 8080, 'PORT', 1, 65_535);
const intervalSeconds = readInteger(process.env.CHECK_INTERVAL_SECONDS, 15, 'CHECK_INTERVAL_SECONDS', 5, 3600);
const configuredTargets = readTargets(process.env.WATCH_TARGETS, port);
const historyStore = openHistory(process.env.HISTORY_DB || ':memory:', HISTORY_LENGTH);
const occurrences = new Map();
const endpoints = configuredTargets.map(endpoint => {
  const identity = JSON.stringify([endpoint.name, String(endpoint.url)]);
  const occurrence = occurrences.get(identity) ?? 0;
  occurrences.set(identity, occurrence + 1);
  const key = createHash('sha256').update(`${identity}:${occurrence}`).digest('hex');
  return { ...endpoint, key, history: historyStore.read(key) };
});

const assets = new Map(await Promise.all([
  ['/', 'index.html', 'text/html; charset=utf-8'],
  ['/styles.css', 'styles.css', 'text/css; charset=utf-8'],
  ['/dashboard.js', 'dashboard.js', 'text/javascript; charset=utf-8'],
].map(async ([route, filename, type]) => [
  route,
  { type, body: await readFile(new URL(`./public/${filename}`, import.meta.url)) },
])));

const shutdownController = new AbortController();
let lastCycleAt = endpoints.flatMap(({ history }) => history.slice(-1).map(sample => sample.checkedAt))
  .sort().at(-1) ?? null;
let timer;
let historyUnavailable = false;

async function checkAll() {
  const results = await Promise.all(endpoints.map(({ url }) => checkEndpoint(url, shutdownController.signal)));
  if (shutdownController.signal.aborted) return;

  try {
    historyStore.append(endpoints.map(({ key }, index) => [key, results[index]]));
    historyUnavailable = false;
    for (const [index, endpoint] of endpoints.entries()) {
      const result = results[index];
      if (endpoint.history.at(-1)?.up !== result.up) {
        console.log(JSON.stringify({
          event: 'endpoint_status_changed',
          endpoint: endpoint.name,
          up: result.up,
          statusCode: result.statusCode,
          error: result.error,
          checkedAt: result.checkedAt,
        }));
      }
      endpoint.history = [...endpoint.history.slice(1 - HISTORY_LENGTH), result];
    }
    lastCycleAt = new Date().toISOString();
  } catch (error) {
    historyUnavailable = true;
    console.error(JSON.stringify({ event: 'history_write_failed', message: error.message }));
  }

  timer = setTimeout(checkAll, intervalSeconds * 1000);
}

const server = createServer((request, response) => {
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET');
    return sendJson(response, 405, { error: 'Method not allowed' });
  }

  const route = request.url.split('?', 1)[0];
  if (route === '/healthz') {
    return historyUnavailable
      ? sendJson(response, 503, { status: 'degraded', error: 'History storage unavailable' })
      : sendJson(response, 200, { status: 'ok' });
  }
  if (route === '/api/status') {
    return sendJson(response, 200, {
      intervalSeconds,
      historyLength: HISTORY_LENGTH,
      lastCycleAt,
      endpoints: endpoints.map(({ name, history }) => ({ name, history })),
    });
  }

  const asset = assets.get(route);
  if (asset) return send(response, 200, asset.type, asset.body);
  return sendJson(response, 404, { error: 'Not found' });
});

server.listen(port, '0.0.0.0', () => {
  console.log(`Endpoint Watch listening on port ${port}`);
  void checkAll();
});

function shutdown() {
  if (shutdownController.signal.aborted) return;
  shutdownController.abort();
  clearTimeout(timer);
  server.close();
  historyStore.close();
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
