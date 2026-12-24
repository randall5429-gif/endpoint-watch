const summary = document.querySelector('#summary');
const upCount = document.querySelector('#up-count');
const downCount = document.querySelector('#down-count');
const checkInterval = document.querySelector('#check-interval');
const lastUpdated = document.querySelector('#last-updated');
const warning = document.querySelector('#warning');
const endpointList = document.querySelector('#endpoint-list');
const endpointTemplate = document.querySelector('#endpoint-template');
const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' });

function describe(sample) {
  if (!sample) return 'Awaiting first check';
  if (sample.error) return sample.error;
  return `HTTP ${sample.statusCode} · ${sample.latencyMs} ms`;
}

function renderEndpoint(endpoint, historyLength) {
  const item = endpointTemplate.content.firstElementChild.cloneNode(true);
  const latest = endpoint.history.at(-1);
  const state = latest ? (latest.up ? 'up' : 'down') : 'pending';

  item.dataset.state = state;
  item.querySelector('.endpoint-name').textContent = endpoint.name;
  item.querySelector('.response').textContent = describe(latest);
  item.querySelector('.state-label').textContent = { up: 'Up', down: 'Down', pending: 'Pending' }[state];

  const bars = item.querySelector('.history-bars');
  const successes = endpoint.history.filter(sample => sample.up).length;
  bars.setAttribute('aria-label', `Recent checks: ${successes} succeeded, ${endpoint.history.length - successes} failed`);
  bars.style.gridTemplateColumns = `repeat(${historyLength}, minmax(0, 1fr))`;

  const leadingSlots = historyLength - endpoint.history.length;
  for (let slot = 0; slot < historyLength; slot++) {
    const sample = endpoint.history[slot - leadingSlots];
    const bar = document.createElement('span');
    bar.className = 'history-bar';
    if (sample) {
      bar.dataset.state = sample.up ? 'up' : 'down';
      bar.title = `${timeFormat.format(new Date(sample.checkedAt))} · ${describe(sample)}`;
    }
    bars.append(bar);
  }
  return item;
}

function render(data) {
  const up = data.endpoints.filter(endpoint => endpoint.history.at(-1)?.up === true).length;
  const down = data.endpoints.filter(endpoint => endpoint.history.at(-1)?.up === false).length;
  let message = 'Waiting for the first checks';
  if (down > 0) {
    message = down === 1 ? '1 endpoint is down' : `${down} endpoints are down`;
  } else if (up === data.endpoints.length) {
    message = 'All endpoints are up';
  }
  if (summary.textContent !== message) summary.textContent = message;

  upCount.textContent = up;
  downCount.textContent = down;
  checkInterval.textContent = `${data.intervalSeconds}s`;
  lastUpdated.textContent = data.lastCycleAt
    ? `Last checked ${timeFormat.format(new Date(data.lastCycleAt))}`
    : '';
  endpointList.replaceChildren(...data.endpoints.map(endpoint => renderEndpoint(endpoint, data.historyLength)));
}

async function refresh() {
  try {
    const response = await fetch('/api/status', { signal: AbortSignal.timeout(5_000) });
    if (!response.ok) throw new Error('Status request failed');
    render(await response.json());
    warning.hidden = true;
  } catch {
    const message = endpointList.childElementCount
      ? 'Connection lost. The last received checks are still shown.'
      : 'Could not load endpoint status. Retrying shortly.';
    if (warning.hidden || warning.textContent !== message) {
      warning.textContent = message;
      warning.hidden = false;
    }
    if (!endpointList.childElementCount) summary.textContent = 'Dashboard unavailable';
  } finally {
    setTimeout(refresh, 5_000);
  }
}

void refresh();
