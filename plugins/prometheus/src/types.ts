import { z } from 'zod';

const PrometheusUrl = z
  .string()
  .max(2048)
  .optional()
  .describe(
    'Prometheus base URL, e.g. http://prometheus:9090. Defaults to PROMETHEUS_URL on the Open Discovery host, which also decides which other servers may be named; credentials configured there are sent only to that server.',
  );
const Query = z.string().min(1).max(8192);
const Time = z.string().max(64);
const Selector = z.string().max(4096).optional();
const Filter = z.string().max(256).optional();
const Timeout = Time.optional().describe('Evaluation timeout Prometheus enforces, 1s to 120s, e.g. 30s.');
const count = (lowest: number, highest: number, usual: number) =>
  z.number().int().min(lowest).max(highest).default(usual);

export const QueryInputShape = {
  query: Query.describe('PromQL expression, e.g. sum by (job) (rate(http_requests_total[5m]))'),
  time: Time.optional().describe('Evaluation time: now, now-1h, RFC 3339 or Unix seconds. Default now.'),
  timeout: Timeout,
  max_series: count(1, 500, 50).describe('Most series to return. Default 50.'),
  prometheus_url: PrometheusUrl,
} satisfies z.ZodRawShape;

export const QueryRangeInputShape = {
  query: Query.describe('PromQL expression to evaluate at each step.'),
  start: Time.default('now-1h').describe(
    'Range start: now-1h, RFC 3339 or Unix seconds. Default now-1h. A range is at most 366 days.',
  ),
  end: Time.default('now').describe('Range end: now, RFC 3339 or Unix seconds. Default now.'),
  step: Time.optional().describe('Resolution, e.g. 30s or 5m. Raised if needed so the range fits max_points.'),
  max_points: count(2, 1000, 120).describe('Most points per series, besides the first. Default 120.'),
  max_series: count(1, 200, 20).describe('Most series to return. Default 20.'),
  include_points: z.boolean().default(false).describe('Also return every [time, value] point, not just the summary.'),
  timeout: Timeout,
  prometheus_url: PrometheusUrl,
} satisfies z.ZodRawShape;

export const ListMetricsInputShape = {
  filter: Filter.describe('Case-insensitive substring a metric name must contain, e.g. http_request.'),
  selector: Selector.describe('Series selector that restricts the metrics, e.g. {job="node"}.'),
  limit: count(1, 1000, 100).describe('Page size. Default 100.'),
  offset: z.number().int().min(0).default(0).describe('Names to skip; pass next_offset from the previous page.'),
  prometheus_url: PrometheusUrl,
} satisfies z.ZodRawShape;

export const MetricMetadataInputShape = {
  metric: z
    .string()
    .max(256)
    .optional()
    .describe('Metric name, e.g. http_requests_total. Omit for all metrics, up to limit.'),
  limit: count(1, 500, 50).describe('Most metrics to return. Default 50.'),
  prometheus_url: PrometheusUrl,
} satisfies z.ZodRawShape;

export const LabelValuesInputShape = {
  label: z
    .string()
    .max(256)
    .regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/)
    .optional()
    .describe('Label name, e.g. job or instance. Omit to list label names.'),
  selector: Selector.describe('Series selector to scope the values, e.g. up{job="node"}.'),
  filter: Filter.describe('Case-insensitive substring a value must contain.'),
  // Bounded to a recent window by default, so a label with many values does not scan all the storage.
  start: Time.default('now-1h').describe('Window start. Default now-1h.'),
  end: Time.default('now').describe('Window end. Default now.'),
  limit: count(1, 2000, 200).describe('Most values to return. Default 200.'),
  prometheus_url: PrometheusUrl,
} satisfies z.ZodRawShape;

export const TargetsInputShape = {
  job: z.string().max(1024).optional().describe('Only targets of this job (scrape pool).'),
  health: z.enum(['up', 'down', 'unknown', 'any']).default('any').describe('Only targets in this state. Default any.'),
  limit: count(1, 500, 50).describe('Most targets to list. Default 50.'),
  prometheus_url: PrometheusUrl,
} satisfies z.ZodRawShape;

export const AlertsInputShape = {
  state: z.enum(['firing', 'pending', 'any']).default('any').describe('Only alerts in this state. Default any.'),
  limit: count(1, 500, 50).describe('Most alerts to list. Default 50.'),
  prometheus_url: PrometheusUrl,
} satisfies z.ZodRawShape;

export const StatusInputShape = { prometheus_url: PrometheusUrl } satisfies z.ZodRawShape;

export const TriageArgsShape = {
  service: z.string().max(256).describe('The service to investigate, as its job label reads, e.g. api or node.'),
  symptom: z
    .string()
    .max(4000)
    .optional()
    .describe('What was reported, e.g. slow responses since 14:00. Leave empty for a general health check.'),
} satisfies z.ZodRawShape;

/** What a handler is given: the input after its schema has filled in the defaults. */
export type Input<Shape extends z.ZodRawShape> = z.infer<z.ZodObject<Shape>>;
