# net-utils changelog

## 1.1.0

The first release from this repository. It has the tools and behaviour of the `net-utils` 1.0.0 that
is built into MCP Open Discovery at the time of this release.

The marketplace also has an earlier `net-utils` 1.0.0, from October 2026. Compared with that one:

- A host, DNS server, interface name or WHOIS query that is not in its own format is refused.
- `mcp_od_net_wget` returns at most 2 MiB, follows `max_redirect` exactly, and reports `final_url`,
  `redirects` and `truncated`.
- With `MCP_OD_FETCH_PUBLIC_ONLY` on, `mcp_od_net_wget` connects only to public internet addresses. It
  is off by default.
- Each program that a tool runs gets a short list of environment variables, a deadline and at most
  1 MiB of output, and ends when the client cancels the call. At most 32 run at once.
