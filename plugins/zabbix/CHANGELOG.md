# zabbix changelog

## 1.2.2

- The package now includes its license text and names its copyright holder and maintainers. No change to the tools.

## 1.2.1

The tools work with Zabbix 7.0, 7.2 and 8.0. They sent parameters that Zabbix does not have, which 6.4 ignores and later versions refuse. Every tool was tried on 6.0, 6.4, 7.0, 7.2 and 8.0.

- Every call failed from 7.2 on, because the session was sent in a field that is gone. It is now sent in the `Authorization` header there, and as before to older versions.
- `mcp_od_zabbix_get_problems` failed from 7.0 on. On older versions the hosts of a problem were always empty, and are now given.
- `mcp_od_zabbix_get_alerts` with `actionIds` or `eventIds` failed from 7.0 on. **On older versions it returned every alert.** It now returns the alerts asked for.
- `mcp_od_zabbix_host_discover` always returned an empty list of templates, and from 7.2 on an empty list of groups. Both are now filled, also in the discovery claims.
- `mcp_od_zabbix_get_events` returned nothing for `discovery` and `autoregistration`, and only events about triggers for `internal`. It now returns them all.

What to check when you update:

- The `value` of an event that is not about a trigger uses other words: `UP`, `DOWN`, `DISCOVERED` or `LOST` for `discovery`, `NORMAL` or `UNKNOWN` for `internal`, and `null` for `autoregistration`.
- `hostFilter` with `eventType` `discovery` or `autoregistration` is an error. These events belong to no host.
- A list that Zabbix leaves out of its answer is an error, not an empty list.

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
