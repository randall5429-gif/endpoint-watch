import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

function close(server) {
  return new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  });
}

async function startDashboard(context, targets, { historyDb = '', minimumChecks = 1 } = {}) {
  const portReservation = createServer();
  const port = await listen(portReservation);
  await close(portReservation);

  const child = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], {
    env: {
      ...process.env,
      PORT: String(port),
      CHECK_INTERVAL_SECONDS: '5',
      WATCH_TARGETS: targets ? JSON.stringify(targets) : '',
      HISTORY_DB: historyDb,
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  const exited = once(child, 'exit');
  function stop() {
    if (child.exitCode === null && child.signalCode === null && !child.killed) child.kill();
    return exited;
  }
  context.after(stop);

  let diagnostics = '';
  child.stderr.setEncoding('utf8').on('data', chunk => { diagnostics += chunk; });
  const baseUrl = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 60 && child.exitCode === null; attempt++) {
    try {
      const response = await fetch(`${baseUrl}/api/status`, { signal: AbortSignal.timeout(500) });
      const status = await response.json();
      if (status.lastCycleAt && status.endpoints.every(({ history }) => history.length >= minimumChecks)) {
        return { baseUrl, status, stop };
      }
    } catch {
      // The child may still be starting.
    }
    await delay(100);
  }
  await stop();
  assert.fail(`The dashboard did not reach the expected check count. ${diagnostics}`);
}

test('the default dashboard serves the UI and checks its own health endpoint', async context => {
  const { baseUrl, status } = await startDashboard(context);

  assert.equal(status.endpoints[0].name, 'Local dashboard');
  assert.equal(status.endpoints[0].history.at(-1).up, true);
  assert.equal(status.historyLength, 24);

  const page = await fetch(baseUrl);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<title>Endpoint Watch<\/title>/);
  const health = await fetch(`${baseUrl}/healthz`);
  assert.deepEqual(await health.json(), { status: 'ok' });
});

test('upstream failures and redirects appear in history while dashboard health stays green', async context => {
  const fixture = createServer((request, response) => {
    if (request.url === '/redirect') {
      response.writeHead(302, { Location: '/ok' });
    } else {
      response.writeHead(request.url === '/ok' ? 204 : 503);
    }
    response.end();
  });
  const fixturePort = await listen(fixture);
  context.after(() => close(fixture));
  const fixtureUrl = `http://127.0.0.1:${fixturePort}`;

  const { baseUrl, status } = await startDashboard(context, [
    { name: 'Healthy', url: `${fixtureUrl}/ok` },
    { name: 'Unavailable', url: `${fixtureUrl}/down` },
    { name: 'Redirect', url: `${fixtureUrl}/redirect` },
  ]);

  assert.deepEqual(status.endpoints.map(({ name, history }) => {
    const latest = history.at(-1);
    assert.ok(latest.latencyMs >= 0);
    return [name, latest.up, latest.statusCode];
  }), [
    ['Healthy', true, 204],
    ['Unavailable', false, 503],
    ['Redirect', false, 302],
  ]);
  assert.equal(JSON.stringify(status).includes(fixtureUrl), false);
  const health = await fetch(`${baseUrl}/healthz`);
  assert.equal(health.status, 200);
  await health.text();
});

test('history survives a restart and follows the target when its position changes', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'endpoint-watch-test-'));
  const historyDb = join(directory, 'checks.sqlite');
  const fixture = createServer((request, response) => {
    response.writeHead(request.url === '/ok' ? 204 : 503).end();
  });
  let first;
  let restarted;
  context.after(async () => {
    await first?.stop();
    await restarted?.stop();
    if (fixture.listening) await close(fixture);
    await rm(directory, { recursive: true, force: true });
  });

  const fixturePort = await listen(fixture);
  const healthy = { name: 'Healthy', url: `http://127.0.0.1:${fixturePort}/ok` };
  const unavailable = { name: 'Unavailable', url: `http://127.0.0.1:${fixturePort}/down` };
  first = await startDashboard(context, [healthy, unavailable], { historyDb });
  await first.stop();
  restarted = await startDashboard(context, [unavailable, healthy], { historyDb, minimumChecks: 2 });

  const originalUnavailable = first.status.endpoints[1].history[0];
  const originalHealthy = first.status.endpoints[0].history[0];
  assert.deepEqual(restarted.status.endpoints[0].history[0], originalUnavailable);
  assert.deepEqual(restarted.status.endpoints[1].history[0], originalHealthy);
});
