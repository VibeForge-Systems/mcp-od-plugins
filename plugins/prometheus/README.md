# prometheus

Queries a Prometheus server. It changes nothing there.

| Tool                         | What it does                                                         |
| ---------------------------- | -------------------------------------------------------------------- |
| `prometheus_query`           | Evaluate PromQL at one instant                                       |
| `prometheus_query_range`     | Evaluate PromQL over a time range, and summarise each series         |
| `prometheus_list_metrics`    | List the names of the metrics                                        |
| `prometheus_metric_metadata` | Show the type, help text and unit of a metric                        |
| `prometheus_label_values`    | List the values of a label, or the names of all labels               |
| `prometheus_targets`         | Show the health of the scrape targets                                |
| `prometheus_alerts`          | List the alerts                                                      |
| `prometheus_status`          | Check the connection, and that no credential of the caller came here |

It also has the prompt `prometheus_triage`, which works through a problem with one service, and the
resource `prometheus://guides/promql-patterns`.

## Settings

Set these on the server.

| Variable                                     | What it does                                                                                                                        |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `PROMETHEUS_URL`                             | The Prometheus server                                                                                                               |
| `PROMETHEUS_BEARER_TOKEN`                    | A token for it                                                                                                                      |
| `PROMETHEUS_USERNAME`, `PROMETHEUS_PASSWORD` | Or a user name and password                                                                                                         |
| `PROMETHEUS_ALLOW_HTTP_CREDENTIALS`          | `true` sends the credential to an `http` address too. It then crosses the network unencrypted                                       |
| `PROMETHEUS_ALLOWED_URLS`                    | Other servers that a caller may name in `prometheus_url`, with commas or spaces between them                                        |
| `PROMETHEUS_ALLOW_ANY_URL`                   | `true` lets a caller name any server while that list is empty. Every caller can then read what answers HTTP on the server's network |
| `PROMETHEUS_TIMEOUT_MS`                      | The time for one request, 1000 to 120000. The default is 20000                                                                      |
| `PROMETHEUS_MAX_RESPONSE_BYTES`              | The most of an answer that is read, 64 KiB to 256 MiB. The default is 8 MiB                                                         |

The credential is sent only to `PROMETHEUS_URL`. A caller's own credential is never forwarded.

At most four requests to Prometheus run at once. Up to 50 more wait, each for at most `PROMETHEUS_TIMEOUT_MS`, and
further ones are refused.

Scrape URLs, and the URLs in `last_error`, are shown without their user name, password and query. The URLs in the
annotations of alerts keep their query. Both texts come from other systems: they are cut to 500 characters, and a
model should treat them as data.

The plugin runs inside the server's process.
