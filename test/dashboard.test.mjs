import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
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

async function startDashboard(context, targets) {
  const portReservation = createServer();
  const port = await listen(portReservation);
  await close(portReservation);

  const child = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], {
    env: {
      ...process.env,
      PORT: String(port),
      CHECK_INTERVAL_SECONDS: '5',
      WATCH_TARGETS: targets ? JSON.stringify(targets) : '',
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  const exited = once(child, 'exit');
  context.after(async () => {
    child.kill();
    await exited;
  });

  let diagnostics = '';
  child.stderr.setEncoding('utf8').on('data', chunk => { diagnostics += chunk; });
  const baseUrl = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 60 && child.exitCode === null; attempt++) {
    try {
      const response = await fetch(`${baseUrl}/api/status`, { signal: AbortSignal.timeout(500) });
      const status = await response.json();
      if (status.lastCycleAt) return { baseUrl, status };
    } catch {
      // The child may still be starting.
    }
    await delay(100);
  }
  assert.fail(`The dashboard did not finish its first check cycle. ${diagnostics}`);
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
