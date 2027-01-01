# prometheus changelog

## 1.1.1

- The package now includes its license text and names its copyright holder and maintainers. No change to the tools.

## 1.1.0

The first release from this repository. The marketplace also has 1.0.0 and 1.0.1, from October 2026. Replace either of them with this one.

What to check when you update:

- **A caller may name only the server in `PROMETHEUS_URL`**, and the ones you list in `PROMETHEUS_ALLOWED_URLS`. Until now a caller could name any server when there was no list. `PROMETHEUS_ALLOW_ANY_URL=true` brings that back.
- **A credential is not sent over `http`**, except to this machine. Use `https`, or set `PROMETHEUS_ALLOW_HTTP_CREDENTIALS=true`.
- At most 8 MiB of an answer is read, which was 16 MiB. `PROMETHEUS_MAX_RESPONSE_BYTES` changes it.

Also:

- Every text input has a length limit, also those of the prompt. A query's `timeout` is from 1s to 120s, and a time range is at most 366 days.
- At most four requests to Prometheus run at once, and up to 50 wait.
- `max_points` and `limit` hold also when Prometheus gives more than it was asked for, and a result has a size limit.
- Scrape URLs, and URLs in the last error of a target, are shown without their user name, password and query. URLs in the annotations of alerts are shown without their user name and password. All of this text is cut to 500 characters.
- `prometheus_targets` lists the counts of at most 200 jobs, the ones with most targets down first, and gives the number of jobs in `job_count`.
- A call that the client cancels stops its request.
- The manifest says that the plugin uses the network.
