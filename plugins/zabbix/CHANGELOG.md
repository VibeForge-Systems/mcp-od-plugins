# zabbix changelog

## 1.2.0

- With discovery claims on (`CLAIMS_ENABLED`), `mcp_od_zabbix_host_discover` makes no claims from a server the caller named, unless `CLAIMS_ALLOW_CALLER_SOURCES` is on. The claims then carry that server's origin. A server older than that setting refuses such claims.
- In the markdown format, the data is in a fenced JSON block, where nothing in it is a link, an image or HTML.

## 1.1.0

The first release from this repository. It has the tools and behaviour of the `zabbix` 1.0.0 that is
built into MCP Open Discovery at the time of this release.

The marketplace also has an earlier `zabbix` 1.0.0, from October 2026. Compared with that one:

- A login from the server's environment is sent only to `ZABBIX_BASE_URL`, and redirects are not followed.
- A host filter that matches nothing is an error, except in `mcp_od_zabbix_get_inventory`, which searches by name. A time that cannot be read is an error. `limit` is a whole number from 1 to 10,000.
- `mcp_od_zabbix_get_metrics` refuses `timeFrom` and `timeTill`, which it never applied.
- A host that Zabbix has not checked has the availability `unknown`.
- An expired session is renewed. Sessions end after 30 minutes without use.
- A request has a deadline and a size limit.
