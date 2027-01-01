/** The prometheus_triage prompt. */
export function triagePrompt(service: string, symptom: string): string {
  return `Investigate the service "${service}" with this server's Prometheus tools.
What was reported (blank means a general health check): ${symptom}

Read the resource prometheus://guides/promql-patterns first if you are unsure how to query a metric type.

Work in this order, and stop as soon as a step explains the report:
1. prometheus_status: confirm which Prometheus answers and that its last config reload succeeded.
2. prometheus_targets with job set to ${service}: are its targets up, and what is each down target's last_error?
3. prometheus_alerts: is anything firing or pending for this service?
4. prometheus_list_metrics with filter set to part of the service name, then prometheus_metric_metadata on the candidates, so you know which are counters, gauges and histograms.
5. Traffic and errors: prometheus_query_range over the last hour, or the window the report names, on rate() of the request and error counters, split by a status or code label if one exists.
6. Latency: if a histogram exists, histogram_quantile(0.99, sum by (le) (rate(<metric>_bucket[5m]))).
7. Saturation: CPU, memory, and any queue, pool or connection gauges for the same instances.

Use rate() and increase() only on counters, never on gauges. Keep ranges as short as the question allows.

Report what is wrong, or that nothing is; the evidence; every PromQL query you ran; and what to check next. If a metric you needed does not exist, say so instead of guessing.`;
}

/** The prometheus://guides/promql-patterns resource. */
export const PROMQL_PATTERNS = `# PromQL patterns for investigation

## Pick the function by metric type
Check the type with prometheus_metric_metadata before writing the query.

| Type | Use | Avoid |
|---|---|---|
| counter (often \`_total\`) | \`rate(m[5m])\` per second, \`increase(m[1h])\` per window | the raw value; it only grows and resets on restart |
| gauge | the value itself, \`avg_over_time(m[10m])\`, \`max_over_time(m[10m])\` | \`rate()\` and \`increase()\` |
| histogram (\`_bucket\`, \`_sum\`, \`_count\`) | \`histogram_quantile(0.99, sum by (le) (rate(m_bucket[5m])))\` | averaging quantiles across instances |
| summary (\`quantile\` label) | the pre-computed quantile of one instance | aggregating quantiles; it is not meaningful |

## Common questions
- Is it up? \`up{job="api"}\` is 1 for a target scraped successfully and 0 otherwise.
- Error ratio: \`sum(rate(http_requests_total{code=~"5.."}[5m])) / sum(rate(http_requests_total[5m]))\`
- Busiest instances: \`topk(5, sum by (instance) (rate(http_requests_total[5m])))\`
- Mean latency from a histogram: \`rate(m_sum[5m]) / rate(m_count[5m])\`
- CPU in use per node: \`1 - avg by (instance) (rate(node_cpu_seconds_total{mode="idle"}[5m]))\`
- Memory available per node: \`node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes\`
- Disk filling within 4 hours: \`predict_linear(node_filesystem_avail_bytes[1h], 4 * 3600) < 0\`
- Recent restarts: \`changes(process_start_time_seconds[1h]) > 0\`
- Absent data: \`absent(up{job="api"})\` returns 1 when nothing matches.

## Keep queries cheap
- Make the range window at least four times the scrape interval: \`[5m]\` for a 15s or 1m scrape.
- Aggregate early with \`sum by (...)\`, so fewer series come back.
- Prefer a short range: prometheus_query_range raises the step so a long range stays within max_points.
- Select by \`job\` or \`instance\` first; a regex over every series is the expensive case.`;
