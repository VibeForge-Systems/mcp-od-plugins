import { prometheusGet, type CallExtra } from './client';
import { maxResultBytes } from './result-limit';
import { RESULT_TYPE_COMPLETE, type ToolResponse } from './shared';
import { isoTime, parseDurationSeconds, parseTimeoutSeconds, parseTimeSeconds, parseWindow } from './time';
import type {
  AlertsInputShape,
  Input,
  LabelValuesInputShape,
  ListMetricsInputShape,
  MetricMetadataInputShape,
  QueryInputShape,
  QueryRangeInputShape,
  StatusInputShape,
  TargetsInputShape,
} from './types';

type Labels = Record<string, string>;
type Sample = [time: number, value: string];
interface Series {
  metric: Labels;
  value?: Sample;
  values?: Sample[];
  histogram?: [time: number, histogram: unknown];
  histograms?: unknown[];
}

function text(data: unknown): ToolResponse {
  return { resultType: RESULT_TYPE_COMPLETE, content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
}

/** How many bytes `data` takes in a result as it goes over the wire, where the JSON text is escaped once more. */
const wireSize = (data: unknown) => Buffer.byteLength(JSON.stringify(text(data)));

/**
 * The answer with the first `max` rows, or with as many as one result may hold. Prometheus may ignore a limit,
 * and one row can be of any size. Each row is written and measured once, so this takes no longer than its answer.
 */
function listAnswer<Row>(
  rows: Row[],
  max: number,
  write: (row: Row) => unknown,
  build: (shown: unknown[]) => Record<string, unknown>,
): ToolResponse {
  const limit = maxResultBytes();
  const shown: unknown[] = [];
  let size = wireSize(build([]));
  const empty = wireSize({ rows: [] });
  for (const row of rows.slice(0, max)) {
    const written = write(row);
    size += wireSize({ rows: [written] }) - empty;
    if (size > limit) break;
    shown.push(written);
  }
  if (size > limit && shown.length === 0) {
    throw new Error(
      `One row of this answer is larger than a result may be (${limit} bytes). Ask for something narrower.`,
    );
  }
  return text(build(shown));
}

const listOf = <Row>(value: unknown): Row[] => (Array.isArray(value) ? (value as Row[]) : []);
const noneIfEmpty = (warnings: unknown[]) => (warnings.length > 0 ? warnings : undefined);

/** Prometheus writes a sample as text. NaN and the infinities stay text, because JSON has no number for them. */
function sampleValue(raw: unknown): number | string {
  const value = Number(raw);
  return Number.isFinite(value) ? value : String(raw);
}

function containing(names: string[], filter: string | undefined): string[] {
  const needle = (filter ?? '').toLowerCase();
  return needle ? names.filter((name) => String(name).toLowerCase().includes(needle)) : names;
}

export async function query(args: Input<typeof QueryInputShape>, extra?: CallExtra): Promise<ToolResponse> {
  const { base, data, warnings } = await prometheusGet<{ resultType: string; result: unknown }>(
    args.prometheus_url,
    extra,
    '/api/v1/query',
    {
      query: args.query,
      time: args.time ? parseTimeSeconds(args.time, Date.now() / 1000) : undefined,
      timeout: args.timeout ? parseTimeoutSeconds(args.timeout) : undefined,
    },
  );
  const head = { prometheus: base, query: args.query, result_type: data.resultType };
  if (data.resultType === 'scalar' || data.resultType === 'string') {
    const [at, value] = data.result as Sample;
    return text({
      ...head,
      evaluated_at: isoTime(at),
      value: sampleValue(value),
      warnings: noneIfEmpty(warnings),
    });
  }
  const series = listOf<Series>(data.result);
  return listAnswer(
    series,
    args.max_series,
    ({ metric, value, values = [], histogram }) => {
      if (value) return { metric, value: sampleValue(value[1]), at: isoTime(value[0]) };
      if (histogram) return { metric, histogram: histogram[1], at: isoTime(histogram[0]) };
      // A range selector at the top level gives a series of samples: report its shape, not every sample.
      const last = values[values.length - 1];
      return {
        metric,
        samples: values.length,
        last: last ? sampleValue(last[1]) : null,
        last_at: last ? isoTime(last[0]) : null,
      };
    },
    (result) => ({
      ...head,
      series_count: series.length,
      returned: result.length,
      truncated: series.length > result.length,
      result,
      warnings: noneIfEmpty(warnings),
    }),
  );
}

export async function queryRange(args: Input<typeof QueryRangeInputShape>, extra?: CallExtra): Promise<ToolResponse> {
  const { start, end } = parseWindow(args.start || 'now-1h', args.end || 'now');
  // A tiny step over a long range is the classic expensive query, so the step is never finer than this.
  const finest = Math.max(1, Math.ceil((end - start) / args.max_points));
  const requested = args.step ? parseDurationSeconds(args.step) : 0;
  const step = Math.max(requested, finest);
  const { base, data, warnings } = await prometheusGet<{ result: unknown }>(
    args.prometheus_url,
    extra,
    '/api/v1/query_range',
    {
      query: args.query,
      start,
      end,
      step,
      timeout: args.timeout ? parseTimeoutSeconds(args.timeout) : undefined,
    },
  );

  const series = listOf<Series>(data.result);
  // Both ends of the range are points, so a range of n steps has one more.
  const mostPoints = args.max_points + 1;
  return listAnswer(
    series,
    args.max_series,
    ({ metric, values: all = [], histograms }) => {
      const samples = all.slice(0, mostPoints);
      const values = samples.map((sample) => sampleValue(sample[1]));
      const numbers = values.filter((value): value is number => typeof value === 'number');
      return {
        metric,
        points: values.length,
        points_truncated: all.length > samples.length ? true : undefined,
        first: values[0] ?? null,
        last: values[values.length - 1] ?? null,
        min: numbers.length ? Math.min(...numbers) : null,
        max: numbers.length ? Math.max(...numbers) : null,
        avg: numbers.length ? numbers.reduce((a, b) => a + b, 0) / numbers.length : null,
        values: args.include_points ? samples.map((sample, i) => [isoTime(sample[0]), values[i]]) : undefined,
        native_histogram_points: histograms?.length,
      };
    },
    (shown) => ({
      prometheus: base,
      query: args.query,
      start: isoTime(start),
      end: isoTime(end),
      step_seconds: step,
      step_raised:
        requested > 0 && step > requested
          ? `raised from ${requested}s so the range fits ${args.max_points} points`
          : undefined,
      series_count: series.length,
      returned: shown.length,
      truncated: series.length > shown.length,
      series: shown,
      warnings: noneIfEmpty(warnings),
    }),
  );
}

export async function listMetrics(args: Input<typeof ListMetricsInputShape>, extra?: CallExtra): Promise<ToolResponse> {
  const { base, data, warnings } = await prometheusGet<unknown>(
    args.prometheus_url,
    extra,
    '/api/v1/label/__name__/values',
    { 'match[]': args.selector },
  );
  const all = listOf<string>(data);
  const matched = containing(all, args.filter);
  return listAnswer(matched.slice(args.offset), args.limit, String, (page) => ({
    prometheus: base,
    total_metrics: all.length,
    matched: matched.length,
    offset: args.offset,
    returned: page.length,
    next_offset: args.offset + page.length < matched.length ? args.offset + page.length : null,
    metrics: page,
    warnings: noneIfEmpty(warnings),
  }));
}

export async function metricMetadata(
  args: Input<typeof MetricMetadataInputShape>,
  extra?: CallExtra,
): Promise<ToolResponse> {
  const { base, data, warnings } = await prometheusGet<Record<string, unknown> | null>(
    args.prometheus_url,
    extra,
    '/api/v1/metadata',
    { limit: args.limit, metric: args.metric },
  );
  const entries = Object.entries(data ?? {});
  return listAnswer(
    entries,
    args.limit,
    ([metric, variants]) => ({
      metric,
      // A metric that several jobs expose can have more than one entry.
      metadata: listOf<{ type: string; help: string; unit: string }>(variants).map(({ type, help, unit }) => ({
        type,
        help,
        unit: unit || undefined,
      })),
    }),
    (metrics) => ({
      prometheus: base,
      returned: metrics.length,
      truncated: entries.length > metrics.length ? true : undefined,
      metrics,
      note:
        args.metric && entries.length === 0
          ? `Prometheus holds no metadata for ${JSON.stringify(args.metric)}. It may not exist, or it may come from a recording rule, which carries none.`
          : undefined,
      warnings: noneIfEmpty(warnings),
    }),
  );
}

export async function labelValues(args: Input<typeof LabelValuesInputShape>, extra?: CallExtra): Promise<ToolResponse> {
  const { start, end } = parseWindow(args.start || 'now-1h', args.end || 'now');
  const { base, data, warnings } = await prometheusGet<unknown>(
    args.prometheus_url,
    extra,
    args.label ? `/api/v1/label/${encodeURIComponent(args.label)}/values` : '/api/v1/labels',
    { start, end, 'match[]': args.selector },
  );
  const all = listOf<string>(data);
  const matched = containing(all, args.filter);
  return listAnswer(matched, args.limit, String, (values) => ({
    prometheus: base,
    label: args.label ?? null,
    listing: args.label ? 'label values' : 'label names',
    window: { start: isoTime(start), end: isoTime(end) },
    total: all.length,
    matched: matched.length,
    returned: values.length,
    truncated: matched.length > values.length,
    values,
    warnings: noneIfEmpty(warnings),
  }));
}

/** A URL without its user name and password. */
function withoutLogin(url: URL): string {
  url.username = '';
  url.password = '';
  return url.href;
}

/** A URL without its query and fragment too: a target's address can hold a token there. */
function addressOnly(url: URL): string {
  const more = url.search || url.hash ? '?…' : '';
  url.search = '';
  url.hash = '';
  return withoutLogin(url) + more;
}

function shownUrl(text: string, show: (url: URL) => string): string {
  try {
    return show(new URL(text));
  } catch {
    return '(not a URL)';
  }
}

const MAX_REMOTE_TEXT = 500;
/** Read past the cut, so that a URL there is seen whole: half of one can end inside its password. */
const MAX_URL = 2048;
const URLS = /\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s"'<>]+/gi;
/** Control characters but the line break, and the invisible ones that change or hide text. */
const INVISIBLE = /(?!\n)[\p{Cc}\u200b\u2028-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e007f}]+/gu;

/** Text that a target or an alert rule wrote, cut to a fixed length, with its URLs as `show` writes them. */
function remoteText(value: unknown, show: (url: URL) => string): string | undefined {
  if (typeof value !== 'string' || value === '') return undefined;
  const part = value.slice(0, MAX_REMOTE_TEXT + MAX_URL);
  const isWhole = (end: number) => end < part.length || part.length === value.length;
  const plain = part
    .replace(URLS, (url: string, at: number) => (isWhole(at + url.length) ? shownUrl(url, show) : '(a long URL)'))
    .replace(INVISIBLE, ' ');
  return plain.length > MAX_REMOTE_TEXT || part.length < value.length ? `${plain.slice(0, MAX_REMOTE_TEXT)}…` : plain;
}

const MAX_JOBS = 200;

interface ScrapeTarget {
  scrapePool?: string;
  labels?: Labels;
  health?: string;
  scrapeUrl?: string;
  lastScrape?: string;
  lastScrapeDuration?: number;
  lastError?: string;
}

export async function targets(args: Input<typeof TargetsInputShape>, extra?: CallExtra): Promise<ToolResponse> {
  const { base, data } = await prometheusGet<{ activeTargets?: unknown; droppedTargets?: unknown } | null>(
    args.prometheus_url,
    extra,
    '/api/v1/targets',
    { state: 'active' },
  );
  const active = listOf<ScrapeTarget>(data?.activeTargets);
  const jobs = new Map<string, { job: string; up: number; down: number; unknown: number }>();
  for (const { scrapePool, labels, health } of active) {
    const job = scrapePool || labels?.job || '(none)';
    const row = jobs.get(job) ?? { job, up: 0, down: 0, unknown: 0 };
    row[health === 'up' || health === 'down' ? health : 'unknown'] += 1;
    jobs.set(job, row);
  }
  const selected = active
    .filter(({ scrapePool, labels }) => !args.job || scrapePool === args.job || labels?.job === args.job)
    .filter(({ health }) => args.health === 'any' || health === args.health)
    // Unhealthy targets first: they are what an investigation looks for.
    .sort((a, b) => Number(a.health === 'up') - Number(b.health === 'up'));
  const jobRows = [...jobs.values()].sort((a, b) => b.down - a.down || a.job.localeCompare(b.job));
  return listAnswer(
    selected,
    args.limit,
    (target) => ({
      job: target.scrapePool,
      instance: target.labels?.instance,
      health: target.health,
      scrape_url: target.scrapeUrl ? shownUrl(target.scrapeUrl, addressOnly) : undefined,
      last_scrape: target.lastScrape,
      last_scrape_seconds: target.lastScrapeDuration,
      last_error: remoteText(target.lastError, addressOnly),
    }),
    (shown) => ({
      prometheus: base,
      active_targets: active.length,
      dropped_targets: listOf(data?.droppedTargets).length,
      job_count: jobRows.length,
      jobs: jobRows.slice(0, MAX_JOBS),
      matched: selected.length,
      returned: shown.length,
      truncated: selected.length > shown.length,
      targets: shown,
    }),
  );
}

interface Alert {
  state: string;
  activeAt?: string;
  value?: string;
  labels?: Labels;
  annotations?: Record<string, unknown>;
}

export async function alerts(args: Input<typeof AlertsInputShape>, extra?: CallExtra): Promise<ToolResponse> {
  const { base, data } = await prometheusGet<{ alerts?: unknown } | null>(args.prometheus_url, extra, '/api/v1/alerts');
  const all = listOf<Alert>(data?.alerts);
  const counts: Record<string, number> = {};
  for (const { state } of all) counts[state] = (counts[state] ?? 0) + 1;
  const selected = all
    .filter(({ state }) => args.state === 'any' || state === args.state)
    .sort(
      (a, b) =>
        Number(a.state !== 'firing') - Number(b.state !== 'firing') ||
        String(a.activeAt).localeCompare(String(b.activeAt)),
    );
  return listAnswer(
    selected,
    args.limit,
    (alert) => {
      const { alertname, severity, ...labels } = alert.labels ?? {};
      return {
        alertname,
        state: alert.state,
        severity,
        active_since: alert.activeAt,
        value: sampleValue(alert.value),
        labels,
        // The links of an alert rule go to dashboards, which need their query.
        annotations: Object.fromEntries(
          Object.entries(alert.annotations ?? {}).map(([name, value]) => [name, remoteText(value, withoutLogin)]),
        ),
      };
    },
    (shown) => ({
      prometheus: base,
      total: all.length,
      by_state: counts,
      matched: selected.length,
      returned: shown.length,
      truncated: selected.length > shown.length,
      alerts: shown,
    }),
  );
}

const CREDENTIAL_HEADERS = ['authorization', 'proxy-authorization', 'cookie'];

function looksLikeCredential(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const given = value.trim();
  return /^(bearer|basic)\s+\S{8,}/i.test(given) || /^eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]+$/.test(given);
}

/**
 * What this plugin was given about its caller, by name only. The server should never hand a plugin the
 * caller's credentials. This reports whether it did, and prints no value.
 */
function credentialSelfCheck(extra: CallExtra | undefined) {
  const found: string[] = [];
  const seen = new WeakSet<object>();
  const scan = (value: unknown, path: string, depth: number): void => {
    if (found.length >= 20 || depth > 6) return;
    if (looksLikeCredential(value)) found.push(path);
    if (typeof value !== 'object' || value === null || value instanceof AbortSignal || seen.has(value)) return;
    seen.add(value);
    for (const [key, child] of Object.entries(value)) scan(child, `${path}.${key}`, depth + 1);
  };
  scan(extra, 'extra', 0);

  const headers = extra?.requestInfo?.headers ?? {};
  const names = Object.keys(headers)
    .map((name) => name.toLowerCase())
    .sort();
  const received = names.filter((name) => CREDENTIAL_HEADERS.includes(name));
  const auth = extra?.authInfo;
  return {
    verdict:
      found.length === 0 && received.length === 0
        ? 'no caller credentials reached this plugin'
        : 'CALLER CREDENTIALS REACHED THIS PLUGIN',
    header_names: names,
    credential_headers_received: received,
    credential_like_values_at: found,
    caller: auth
      ? {
          client_id: auth.clientId || null,
          subject: typeof auth.extra?.sub === 'string' ? auth.extra.sub : null,
          scopes: Array.isArray(auth.scopes) ? auth.scopes.length : 0,
          // The server passes a short fixed marker. A real token is long or has the form of a credential.
          token_withheld:
            typeof auth.token !== 'string' || (auth.token.length < 40 && !looksLikeCredential(auth.token)),
        }
      : null,
    trace_headers_forwarded: ['traceparent', 'tracestate'].filter((name) => typeof headers[name] === 'string'),
  };
}

export async function status(args: Input<typeof StatusInputShape>, extra?: CallExtra): Promise<ToolResponse> {
  const get = <T>(path: string, params?: Record<string, number>) =>
    prometheusGet<T & { error?: string }>(args.prometheus_url, extra, path, params);
  // The two that only add detail may fail, for instance behind a proxy that allows few paths.
  const detail = <T>(path: string, params?: Record<string, number>) =>
    get<Partial<T>>(path, params).then(
      (answer) => answer.data,
      (error: Error) => ({ error: error.message }) as Partial<T> & { error?: string },
    );
  const { base, data } = await get<{ version?: string; revision?: string; goVersion?: string }>(
    '/api/v1/status/buildinfo',
  );
  const runtime = await detail<{ startTime: string; storageRetention: string; reloadConfigSuccess: boolean }>(
    '/api/v1/status/runtimeinfo',
  );
  const tsdb = await detail<{ headStats: { numSeries?: number } }>('/api/v1/status/tsdb', { limit: 1 });
  return text({
    prometheus: base,
    configured_by: args.prometheus_url ? 'prometheus_url argument' : 'PROMETHEUS_URL',
    version: data.version,
    revision: data.revision,
    go_version: data.goVersion,
    started: runtime.startTime,
    storage_retention: runtime.storageRetention,
    last_config_reload_ok: runtime.reloadConfigSuccess,
    head_series: tsdb.headStats?.numSeries,
    runtime_error: runtime.error,
    credential_self_check: credentialSelfCheck(extra),
  });
}
