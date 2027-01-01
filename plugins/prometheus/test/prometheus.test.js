'use strict';

// Runs the built tools against Prometheus stand-ins on loopback.

const assert = require('node:assert/strict');
const { afterEach, before, test } = require('node:test');

const { z } = require('zod');

const { endless, stall, startHttp } = require('../../../test/helpers/http_fixture.js');
const { callTool, captureTypedPlugin } = require('../../../test/helpers/plugins.js');

const TRACE = '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01';
/** What the server hands a handler: no credential header, and a marker for the token. */
const EXTRA = {
  signal: new AbortController().signal,
  authInfo: { token: '[redacted]', clientId: 'a-client', scopes: ['mcp:read'], extra: { sub: 'user-42' } },
  requestInfo: { headers: { accept: 'application/json', host: 'od', traceparent: TRACE } },
};
const LEAKED = 'Bearer eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ1c2VyLTQyIn0.c2lnbmF0dXJlLXZhbHVl';
const LEAKY_EXTRA = { ...EXTRA, requestInfo: { headers: { ...EXTRA.requestInfo.headers, authorization: LEAKED } } };

let plugin;
const servers = [];

before(async () => {
  plugin = await captureTypedPlugin('prometheus');
});

afterEach(async () => {
  for (const name of Object.keys(process.env)) if (name.startsWith('PROMETHEUS_')) delete process.env[name];
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

async function serve(respond) {
  const server = await startHttp(respond);
  servers.push(server);
  return server;
}

const json = (res, body, status = 200) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};
/** A Prometheus that gives `data` to every request. */
const prometheus = (data) => serve((res) => json(res, { status: 'success', data }));

/** PROMETHEUS_URL, answering with `data`. */
async function configured(data = {}) {
  const server = await prometheus(data);
  process.env.PROMETHEUS_URL = `${server.url}/`;
  return server;
}

async function call(name, input = {}, extra = EXTRA) {
  const { refused, response } = await callTool(plugin, `prometheus_${name}`, input, extra);
  assert.equal(refused, undefined);
  return JSON.parse(response.content[0].text);
}

async function refuses(name, input, pattern, extra = EXTRA) {
  const { refused } = await callTool(plugin, `prometheus_${name}`, input, extra);
  assert.match(refused ?? 'it answered', pattern);
  return refused;
}

const series = (count, points = 1) =>
  Array.from({ length: count }, (_, i) => ({
    metric: { job: `job-${i}` },
    values: Array.from({ length: points }, (_, n) => [1_700_000_000 + n * 60, String(n)]),
  }));

test('query: a vector, cut to max_series', async () => {
  const result = series(5).map(({ metric }, i) => ({ metric, value: [1_700_000_000, i === 0 ? 'NaN' : String(i)] }));
  const { hits, url } = await configured({ resultType: 'vector', result });
  const answer = await call('query', { query: 'up', max_series: 2, time: '1700000000', timeout: '1m30s' });
  assert.deepEqual(answer, {
    prometheus: url,
    query: 'up',
    result_type: 'vector',
    series_count: 5,
    returned: 2,
    truncated: true,
    result: [
      { metric: { job: 'job-0' }, value: 'NaN', at: '2023-11-14T22:13:20.000Z' },
      { metric: { job: 'job-1' }, value: 1, at: '2023-11-14T22:13:20.000Z' },
    ],
  });
  assert.equal(hits[0].url, '/api/v1/query?query=up&time=1700000000&timeout=90');
});

test('query: a scalar, and a matrix by its shape only', async () => {
  await configured({ resultType: 'scalar', result: [1_700_000_000, '42'] });
  const scalar = await call('query', { query: 'scalar(count(up))' });
  assert.equal(scalar.value, 42);
  assert.equal(scalar.evaluated_at, '2023-11-14T22:13:20.000Z');

  await configured({ resultType: 'matrix', result: series(1, 3) });
  const { result } = await call('query', { query: 'up[5m]' });
  assert.deepEqual(result, [{ metric: { job: 'job-0' }, samples: 3, last: 2, last_at: '2023-11-14T22:15:20.000Z' }]);
});

test('query_range: the step fits max_points, and each series is summarised', async () => {
  const { hits } = await configured({ resultType: 'matrix', result: series(3, 4) });
  const input = { query: 'up', start: '1700000000', end: '1700021600', step: '1s', max_points: 60, max_series: 2 };
  const answer = await call('query_range', input);
  assert.equal(answer.step_seconds, 360);
  assert.match(answer.step_raised, /raised from 1s/);
  assert.equal(new URLSearchParams(hits[0].url.split('?')[1]).get('step'), '360');
  assert.deepEqual([answer.series_count, answer.returned, answer.truncated], [3, 2, true]);
  assert.deepEqual(answer.series[0], {
    metric: { job: 'job-0' },
    points: 4,
    first: 0,
    last: 3,
    min: 0,
    max: 3,
    avg: 1.5,
  });
  const { values } = (await call('query_range', { ...input, include_points: true })).series[0];
  assert.deepEqual(values[1], ['2023-11-14T22:14:20.000Z', 1]);
});

test('the limits hold when Prometheus ignores them', async () => {
  await configured({ resultType: 'matrix', result: series(1, 500) });
  const range = await call('query_range', { query: 'up', max_points: 10, include_points: true });
  assert.deepEqual([range.series[0].points, range.series[0].values.length], [11, 11]);
  assert.equal(range.series[0].points_truncated, true);

  const entries = Array.from({ length: 9 }, (_, i) => [`metric_${i}`, [{ type: 'counter', help: 'h', unit: '' }]]);
  await configured(Object.fromEntries(entries));
  const metadata = await call('metric_metadata', { limit: 3 });
  assert.deepEqual([metadata.returned, metadata.truncated, metadata.metrics.length], [3, true, 3]);
  assert.deepEqual(metadata.metrics[0], { metric: 'metric_0', metadata: [{ type: 'counter', help: 'h' }] });

  const activeTargets = Array.from({ length: 5 }, (_, i) => ({ scrapePool: `job-${i}`, health: 'up' }));
  const alerts = activeTargets.map(() => ({ state: 'firing', labels: { alertname: 'Down' } }));
  await configured({ activeTargets, alerts });
  for (const name of ['targets', 'alerts']) {
    const answer = await call(name, { limit: 2 });
    assert.deepEqual([answer.matched, answer.returned, answer[name].length, answer.truncated], [5, 2, 2, true], name);
  }
});

test('targets counts every job, and lists the 200 with most targets down', async () => {
  const activeTargets = Array.from({ length: 300 }, (_, i) => ({
    scrapePool: `job-${i}`,
    health: i === 299 ? 'down' : 'up',
  }));
  await configured({ activeTargets });
  const { job_count: count, jobs } = await call('targets', { limit: 1 });
  assert.deepEqual([count, jobs.length, jobs[0]], [300, 200, { job: 'job-299', up: 0, down: 1, unknown: 0 }]);
});

test('an answer is cut to what one result may hold', async (t) => {
  process.env.MCP_OD_MAX_RESULT_BYTES = '65536';
  t.after(() => delete process.env.MCP_OD_MAX_RESULT_BYTES);
  await configured(Array.from({ length: 2000 }, (_, i) => `${'x'.repeat(200)}${i}`));
  const answer = await call('label_values', { label: 'job', limit: 2000 });
  assert.equal(answer.total, 2000);
  assert.ok(answer.returned > 100 && answer.returned < 400, String(answer.returned));
  assert.equal(answer.values.length, answer.returned);
  assert.equal(answer.truncated, true);
});

test('a row of any size is measured once', async (t) => {
  const huge = { metric: { a: 'x'.repeat(5 * 1024 * 1024) }, value: [1_700_000_000, '1'] };
  const small = Array.from({ length: 400 }, (_, i) => ({ metric: { i: String(i) }, value: [1_700_000_000, '1'] }));
  const answers = [
    [huge, ...small],
    [...small, huge, ...small],
  ];
  process.env.PROMETHEUS_URL = (
    await serve((res) => json(res, { status: 'success', data: { resultType: 'vector', result: answers.shift() } }))
  ).url;
  const stringify = t.mock.method(JSON, 'stringify');
  const large = () => stringify.mock.calls.filter(({ result }) => result?.length > 4 * 1024 * 1024).length;

  await refuses('query', { query: 'up', max_series: 500 }, /One row of this answer is larger than a result may be/);
  assert.ok(large() <= 4, `${large()} large texts`);
  stringify.mock.resetCalls();
  const answer = await call('query', { query: 'up', max_series: 500 });
  assert.deepEqual([answer.series_count, answer.returned, answer.truncated], [801, 400, true]);
  assert.ok(large() <= 4, `${large()} large texts`);
});

test('list_metrics filters and pages', async () => {
  const { hits } = await configured(['http_a', 'http_b', 'go_a', 'HTTP_c']);
  const first = await call('list_metrics', { filter: 'http', limit: 2, selector: '{job="api"}' });
  assert.deepEqual(
    [first.total_metrics, first.matched, first.metrics, first.next_offset],
    [4, 3, ['http_a', 'http_b'], 2],
  );
  assert.match(decodeURIComponent(hits[0].url), /match\[\]=\{job="api"\}/);
  const second = await call('list_metrics', { filter: 'http', limit: 2, offset: 2 });
  assert.deepEqual([second.metrics, second.next_offset], [['HTTP_c'], null]);
});

test('metric_metadata says when there is none', async () => {
  await configured({});
  assert.match((await call('metric_metadata', { metric: 'job:x' })).note, /no metadata for "job:x"/);
});

test('label_values: one label, or the names of all', async () => {
  const { hits } = await configured(['api', 'node']);
  assert.deepEqual((await call('label_values', { label: 'job' })).values, ['api', 'node']);
  assert.equal((await call('label_values')).listing, 'label names');
  assert.deepEqual(
    hits.map((hit) => hit.url.split('?')[0]),
    ['/api/v1/label/job/values', '/api/v1/labels'],
  );
  await refuses('label_values', { label: 'job/../../x' }, /./);
  assert.equal(hits.length, 2, 'a name that is not a label is not sent');
});

test('targets: unhealthy first, and no secret of a scrape URL or an error', async () => {
  const target = (job, health, more) => ({ scrapePool: job, labels: { job, instance: 'i' }, health, ...more });
  await configured({
    activeTargets: [
      target('a', 'up', { scrapeUrl: 'http://10.0.0.1:9100/metrics' }),
      target('b', 'down', {
        scrapeUrl: 'https://scraper:hunter2@app.example:8443/metrics?token=hunter2#x',
        lastError: `Get "https://app.example/metrics?token=hunter2": refused\u0000\n\u202e${'z'.repeat(900)}`,
      }),
    ],
    droppedTargets: [{}],
  });
  const answer = await call('targets');
  assert.deepEqual([answer.active_targets, answer.dropped_targets], [2, 1]);
  assert.deepEqual(answer.jobs[0], { job: 'b', up: 0, down: 1, unknown: 0 });
  const [bad, good] = answer.targets;
  assert.equal(bad.scrape_url, 'https://app.example:8443/metrics?…');
  assert.equal(good.scrape_url, 'http://10.0.0.1:9100/metrics');
  assert.match(bad.last_error, /^Get "https:\/\/app\.example\/metrics\?…": refused z+…$/);
  assert.ok(bad.last_error.length <= 501);
  assert.ok(!JSON.stringify(answer).includes('hunter2'));
  assert.equal((await call('targets', { job: 'a', health: 'down' })).matched, 0);
});

test('a URL at the cut of a text shows no part of its password', async () => {
  const secret = 'hunter2'.repeat(6);
  for (let at = 440; at <= 502; at += 1) {
    const url = `https://${at % 2 ? 'reader:8421' : ''}${secret}@wiki.example/x`;
    const lastError = `${'z'.repeat(at)} ${url} ${'y'.repeat(3000)}`;
    await servers.splice(0)[0]?.close();
    await configured({ activeTargets: [{ scrapePool: 'a', health: 'down', lastError }] });
    const shown = (await call('targets')).targets[0].last_error;
    assert.ok(!/hunter|8421|reader/.test(shown), `${at}: ${shown.slice(-80)}`);
    assert.equal(shown.length, 501);
  }
  const lastError = `see https://h/?token=${'hunter2'.repeat(500)}`;
  await configured({ activeTargets: [{ scrapePool: 'a', health: 'down', lastError }] });
  assert.equal((await call('targets')).targets[0].last_error, 'see (a long URL)…');
});

test('alerts: firing first, with counts', async () => {
  const alert = (alertname, state) => ({
    state,
    activeAt: '2026-01-01T00:00:00Z',
    value: '1e+00',
    labels: { alertname, severity: 'page', job: 'api' },
    annotations: { summary: 'Down\nnow', runbook: 'https://u:hunter2@wiki.example/d/x?viewPanel=2&job=api' },
  });
  await configured({ alerts: [alert('Slow', 'pending'), alert('Down', 'firing')] });
  const answer = await call('alerts');
  assert.deepEqual(answer.by_state, { pending: 1, firing: 1 });
  assert.deepEqual(answer.alerts[0], {
    alertname: 'Down',
    state: 'firing',
    severity: 'page',
    active_since: '2026-01-01T00:00:00Z',
    value: 1,
    labels: { job: 'api' },
    annotations: { summary: 'Down\nnow', runbook: 'https://wiki.example/d/x?viewPanel=2&job=api' },
  });
  assert.equal((await call('alerts', { state: 'pending' })).matched, 1);
});

test('status: the connection, and no credential of the caller', async () => {
  const server = await serve((res, { url }) => {
    if (url.startsWith('/api/v1/status/buildinfo')) return json(res, { status: 'success', data: { version: '3.1.0' } });
    if (url.startsWith('/api/v1/status/tsdb')) {
      return json(res, { status: 'success', data: { headStats: { numSeries: 7 } } });
    }
    return json(res, { status: 'error', errorType: 'not_found', error: 'no such page' }, 404);
  });
  process.env.PROMETHEUS_URL = server.url;
  const clean = await call('status');
  assert.deepEqual([clean.version, clean.head_series, clean.configured_by], ['3.1.0', 7, 'PROMETHEUS_URL']);
  assert.match(clean.runtime_error, /not_found/);
  const check = clean.credential_self_check;
  assert.equal(check.verdict, 'no caller credentials reached this plugin');
  assert.deepEqual(check.caller, { client_id: 'a-client', subject: 'user-42', scopes: 1, token_withheld: true });
  assert.deepEqual(check.trace_headers_forwarded, ['traceparent']);

  const leaky = await call('status', {}, LEAKY_EXTRA);
  assert.equal(leaky.credential_self_check.verdict, 'CALLER CREDENTIALS REACHED THIS PLUGIN');
  assert.deepEqual(leaky.credential_self_check.credential_headers_received, ['authorization']);
  assert.deepEqual(leaky.credential_self_check.credential_like_values_at, ['extra.requestInfo.headers.authorization']);
  assert.ok(!JSON.stringify(leaky).includes('eyJhbGci'), 'the value is never printed');
});

test('the configured credential goes to PROMETHEUS_URL alone, and the credential of the caller nowhere', async () => {
  const mine = await configured();
  const other = await prometheus({});
  process.env.PROMETHEUS_ALLOWED_URLS = other.url;
  process.env.PROMETHEUS_BEARER_TOKEN = 'configured-token';
  await call('alerts', {}, LEAKY_EXTRA);
  await call('alerts', { prometheus_url: other.url }, LEAKY_EXTRA);
  assert.equal(mine.hits[0].headers.authorization, 'Bearer configured-token');
  assert.equal(mine.hits[0].headers.traceparent, TRACE);
  assert.equal(other.hits[0].headers.authorization, undefined);

  delete process.env.PROMETHEUS_BEARER_TOKEN;
  Object.assign(process.env, { PROMETHEUS_USERNAME: 'reader', PROMETHEUS_PASSWORD: 'pw' });
  await call('alerts');
  assert.equal(mine.hits.at(-1).headers.authorization, `Basic ${Buffer.from('reader:pw').toString('base64')}`);
});

test('a token that cannot be sent is refused without a quote of it', async () => {
  const { hits } = await configured({ alerts: [] });
  for (const token of ['first-half\nsecond-half', 'first-half second-half', 'first-hälf']) {
    process.env.PROMETHEUS_BEARER_TOKEN = token;
    const error = await refuses('alerts', {}, /PROMETHEUS_BEARER_TOKEN on the Open Discovery host holds/);
    assert.ok(!error.includes('half') && !error.includes('first'), error);
  }
  assert.equal(hits.length, 0);
  process.env.PROMETHEUS_BEARER_TOKEN = 'whole-token\n';
  await call('alerts');
  assert.equal(hits[0].headers.authorization, 'Bearer whole-token');
});

test('the configured credential does not cross a network unencrypted unless the operator says so', async () => {
  process.env.PROMETHEUS_URL = 'http://prometheus.invalid:9090';
  process.env.PROMETHEUS_TIMEOUT_MS = '2000';
  await refuses('alerts', {}, /gave no usable answer/);
  process.env.PROMETHEUS_BEARER_TOKEN = 'configured-token';
  await refuses('alerts', {}, /would send the credential unencrypted/);
  process.env.PROMETHEUS_ALLOW_HTTP_CREDENTIALS = 'true';
  await refuses('alerts', {}, /gave no usable answer/);
  delete process.env.PROMETHEUS_ALLOW_HTTP_CREDENTIALS;
  process.env.PROMETHEUS_URL = 'https://prometheus.invalid:9090';
  await refuses('alerts', {}, /gave no usable answer/);
});

test('a caller names only PROMETHEUS_URL, a listed server, or any with the setting for it', async () => {
  const mine = await configured();
  const other = await prometheus({});
  const named = { prometheus_url: other.url };
  for (const off of [undefined, '', 'false', '0']) {
    if (off === undefined) delete process.env.PROMETHEUS_ALLOW_ANY_URL;
    else process.env.PROMETHEUS_ALLOW_ANY_URL = off;
    await refuses('alerts', named, /is not the server set in PROMETHEUS_URL/);
  }
  process.env.PROMETHEUS_ALLOW_ANY_URL = 'maybe';
  await refuses('alerts', named, /PROMETHEUS_ALLOW_ANY_URL="maybe" is not a boolean/);

  process.env.PROMETHEUS_ALLOW_ANY_URL = 'true';
  process.env.PROMETHEUS_ALLOWED_URLS = ' , http://prometheus.invalid:9090';
  await refuses('alerts', named, /is not in PROMETHEUS_ALLOWED_URLS/);
  assert.equal(other.hits.length, 0, 'a refused server is not contacted');

  await call('alerts', { prometheus_url: mine.url });
  process.env.PROMETHEUS_ALLOWED_URLS = `${other.url}/`;
  await call('alerts', named);
  delete process.env.PROMETHEUS_ALLOWED_URLS;
  await call('alerts', named);
  delete process.env.PROMETHEUS_ALLOW_ANY_URL;
  delete process.env.PROMETHEUS_URL;
  await refuses('alerts', named, /is not the server set in PROMETHEUS_URL/);
  await refuses('alerts', {}, /set PROMETHEUS_URL/);
  assert.equal(other.hits.length, 2);
});

test('an address that is not plain http or https is refused, and a setting is not quoted', async () => {
  await refuses('alerts', { prometheus_url: 'http://u:p@127.0.0.1:1' }, /credentials in the URL/);
  await refuses('alerts', { prometheus_url: 'file:///etc/passwd' }, /http or https/);
  await refuses('alerts', { prometheus_url: 'nonsense' }, /prometheus_url is not a URL/);
  process.env.PROMETHEUS_URL = 'reader hunter2@host';
  assert.ok(!(await refuses('alerts', {}, /PROMETHEUS_URL is not a URL/)).includes('hunter2'));
});

test('a page or JSON that is not from Prometheus is quoted only from a server the operator named', async () => {
  const page = await serve((res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<html>INTERNAL</html>');
  });
  const other = await serve((res, { url }) => {
    if (url.startsWith('/api/v1/alerts'))
      return json(res, { status: 'error', errorType: 'Leak: hunter2', error: 'hunter2' }, 500);
    if (url.startsWith('/api/v1/targets'))
      return json(res, { status: 'error', errorType: 'bad_data', error: 'bad state' }, 400);
    return json(res, { error: 'hunter2' }, 500);
  });
  process.env.PROMETHEUS_ALLOW_ANY_URL = 'true';
  const shown = await refuses('query', { query: 'up', prometheus_url: page.url }, /not JSON \(text\/html\)/);
  assert.ok(!shown.includes('INTERNAL'));
  for (const name of ['alerts', 'label_values']) {
    const error = await refuses(name, { prometheus_url: other.url }, /\(HTTP 500\): no error message/);
    assert.ok(!error.includes('hunter2') && !error.includes('Leak'));
  }
  await refuses('targets', { prometheus_url: other.url }, /\(bad_data\): bad state/);

  process.env.PROMETHEUS_ALLOWED_URLS = page.url;
  await refuses('query', { query: 'up', prometheus_url: page.url }, /INTERNAL/);
  process.env.PROMETHEUS_URL = page.url;
  await refuses('query', { query: 'up' }, /INTERNAL/);
});

test('a redirect is not followed', async () => {
  const other = await prometheus({});
  const server = await serve((res) => {
    res.writeHead(302, { location: other.url });
    res.end();
  });
  process.env.PROMETHEUS_URL = server.url;
  await refuses('alerts', {}, /redirect \(HTTP 302\), which is not followed/);
  assert.equal(other.hits.length, 0);
});

test('an answer has a size limit and a deadline', async () => {
  process.env.PROMETHEUS_MAX_RESPONSE_BYTES = '65536';
  process.env.PROMETHEUS_URL = (await serve(endless)).url;
  await refuses('alerts', {}, /larger than 0\.0625 MiB\. Ask for less, or raise PROMETHEUS_MAX_RESPONSE_BYTES/);
  process.env.PROMETHEUS_TIMEOUT_MS = '1000';
  process.env.PROMETHEUS_URL = (await serve(stall)).url;
  await refuses('alerts', {}, /no complete answer within 1 seconds/);
});

test('at most four requests run at once, and every caller is answered', async () => {
  let open = 0;
  let most = 0;
  const server = await serve((res) => {
    open += 1;
    most = Math.max(most, open);
    setTimeout(() => {
      open -= 1;
      json(res, { status: 'success', data: { alerts: [] } });
    }, 20);
  });
  process.env.PROMETHEUS_URL = server.url;
  await Promise.all(Array.from({ length: 12 }, () => call('alerts')));
  assert.equal(server.hits.length, 12);
  assert.equal(most, 4);

  const many = await Promise.all(
    Array.from({ length: 60 }, () => callTool(plugin, 'prometheus_alerts', {}, EXTRA).then(({ refused }) => refused)),
  );
  assert.equal(many.filter(Boolean).length, 6);
  assert.match(many.find(Boolean), /Too many Prometheus requests are waiting/);
  await call('alerts');
});

test('a call that waits leaves the line when it is cancelled, or has waited its time', async () => {
  process.env.PROMETHEUS_TIMEOUT_MS = '1000';
  const server = await serve(stall);
  process.env.PROMETHEUS_URL = server.url;
  const started = performance.now();
  const running = Array.from({ length: 4 }, () => refuses('alerts', {}, /no complete answer within 1 seconds/));
  const caller = new AbortController();
  const cancelled = Array.from({ length: 50 }, () =>
    refuses('alerts', {}, /The call was cancelled/, { ...EXTRA, signal: caller.signal }),
  );
  await refuses('alerts', {}, /Too many Prometheus requests are waiting/);
  caller.abort();
  await Promise.all(cancelled);
  assert.ok(performance.now() - started < 800, 'they do not wait for the running ones');

  process.env.PROMETHEUS_TIMEOUT_MS = '1200';
  const late = Array.from({ length: 5 }, () => callTool(plugin, 'prometheus_alerts', {}, EXTRA));
  await Promise.all(running);
  const refusals = (await Promise.all(late)).map(({ refused }) => refused);
  assert.equal(refusals.filter((text) => /no complete answer/.test(text)).length, 4);
  assert.equal(refusals.filter((text) => /Prometheus is busy with other requests/.test(text)).length, 1);
  assert.equal(server.hits.length, 8, 'a call that left the line sends nothing');

  await configured({ alerts: [] });
  await Promise.all(Array.from({ length: 8 }, () => call('alerts')));
});

test('a cancelled call stops', async () => {
  process.env.PROMETHEUS_URL = (await serve(stall)).url;
  const caller = new AbortController();
  setTimeout(() => caller.abort(), 50);
  await refuses('alerts', {}, /the call was cancelled/, { ...EXTRA, signal: caller.signal });
});

test('durations and times', () => {
  const { parseDurationSeconds, parseTimeSeconds, parseTimeoutSeconds } = require('../dist/time.js');
  const durations = {
    90: 90,
    1.5: 1.5,
    '90s': 90,
    '1h30m': 5400,
    '1.5h': 5400,
    '1m500ms': 60.5,
    '2d': 172800,
    '1w': 604800,
  };
  for (const [text, seconds] of Object.entries(durations)) assert.equal(parseDurationSeconds(text), seconds, text);
  assert.equal(parseDurationSeconds(' 5m '), 300);
  for (const bad of ['', ' ', 'x', '5q', 'm', '1h 30m', '-5m', '5m3', '1..5s']) {
    assert.throws(() => parseDurationSeconds(bad), /Not a duration/, JSON.stringify(bad));
  }
  const times = {
    now: 1000,
    NOW: 1000,
    'now-5m': 700,
    'now - 5m': 700,
    'now-100': 900,
    1700000000: 1700000000,
    '1970-01-01T00:01:00Z': 60,
  };
  for (const [text, seconds] of Object.entries(times)) assert.equal(parseTimeSeconds(text, 1000), seconds, text);
  for (const bad of ['nowhere', 'now+5m', 'now-', 'yesterday', '9'.repeat(40), `now-${'9'.repeat(40)}y`]) {
    assert.throws(() => parseTimeSeconds(bad, 1000), /Not a (time|duration)/, bad);
  }
  assert.equal(parseTimeoutSeconds('2m'), 120);
  for (const bad of ['0', '500ms', '121s', '1y']) assert.throws(() => parseTimeoutSeconds(bad), /from 1s to 120s/, bad);
});

test('a very long value takes no time to refuse', () => {
  const { serverAddress } = require('../dist/client.js');
  const { parseDurationSeconds, parseTimeSeconds } = require('../dist/time.js');
  const size = 1024 * 1024;
  const cases = [
    () => assert.equal(serverAddress(`http://h/${'/'.repeat(size)}a`), undefined),
    () => assert.throws(() => parseDurationSeconds(`${'1'.repeat(size)}x`), /longer than 64/),
    () => assert.throws(() => parseTimeSeconds(`now-${' '.repeat(size)}a\nb`, 0), /longer than 64/),
    () => assert.throws(() => parseTimeSeconds('1'.repeat(size), 0), /longer than 64/),
  ];
  for (const run of cases) {
    const started = performance.now();
    run();
    assert.ok(performance.now() - started < 50, run.toString());
  }
});

test('a timeout or window out of range is refused before any request', async () => {
  const { hits } = await configured();
  for (const name of ['query', 'query_range']) await refuses(name, { query: 'up', timeout: '1h' }, /from 1s to 120s/);
  await refuses('query_range', { query: 'up', start: '0' }, /longer than 366 days/);
  await refuses('query_range', { query: 'up', start: 'now', end: 'now-1h' }, /end must be later/);
  await refuses('label_values', { label: 'job', start: '0' }, /longer than 366 days/);
  assert.equal(hits.length, 0);
});

test('an empty start or end means the default', async () => {
  const { hits } = await configured({ resultType: 'matrix', result: [] });
  await call('query_range', { query: 'up', start: '', end: '' });
  const sent = new URLSearchParams(hits[0].url.split('?')[1]);
  assert.equal(Math.round(Number(sent.get('end')) - Number(sent.get('start'))), 3600);
  await call('label_values', { label: 'job', start: '', end: '' });
});

test('every text input has a length limit', () => {
  let checked = 0;
  for (const { name, inputSchema } of plugin.tools) {
    const { properties } = z.toJSONSchema(inputSchema, { io: 'input' });
    for (const [input, schema] of Object.entries(properties)) {
      if (schema.type !== 'string' || schema.enum) continue;
      assert.ok(schema.maxLength > 0 && schema.maxLength <= 8192, `${name}.${input}`);
      checked += 1;
    }
  }
  assert.equal(checked, 25);
  const given = Object.values(z.toJSONSchema(z.object(plugin.prompts[0].argsSchema)).properties);
  assert.deepEqual(
    given.map(({ maxLength }) => maxLength),
    [256, 4000],
  );
});

test('the prompt uses its arguments, and names tools and a resource that exist', async () => {
  const [{ handler, argsSchema }] = plugin.prompts;
  const { messages } = await handler(z.object(argsSchema).parse({ service: 'api', symptom: 'slow since 14:00' }));
  const { text } = messages[0].content;
  assert.match(text, /^Investigate the service "api"/);
  assert.match(text, /slow since 14:00/);
  assert.ok(!text.includes('{{') && !text.includes('undefined'));
  const named = new Set(text.match(/\bprometheus_\w+/g));
  for (const name of named) assert.ok(plugin.findTool(name), name);
  assert.ok(named.size >= 5);

  const [resource] = plugin.resources;
  assert.equal(resource.name, 'promql-patterns');
  assert.ok(text.includes(resource.uri), resource.uri);
});
