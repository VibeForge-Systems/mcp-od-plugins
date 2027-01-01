# nmap changelog

## 1.2.1

- The package now includes its license text and names its copyright holder and maintainers. No change to the tools.

## 1.2.0

- A result is at most 4 MiB long, and says when it was cut. `MCP_OD_MAX_RESULT_BYTES` changes that, from 65536 to 67108864. With another value every scan is refused.
- A target that is not in its own format is refused by the input schema, before the tool runs.
- A program that is stopped for writing too much no longer fills the server's memory until it ends.

## 1.1.0

The first release from this repository. It has the tools and behaviour of the `nmap` 1.0.0 that is
built into MCP Open Discovery at the time of this release.

The marketplace also has an earlier `nmap` 1.0.0, from October 2026. Compared with that one:

- A target or port list that is not in its own format is refused. A call takes several targets, separated by commas or spaces, and IPv6 addresses.
- One call covers at most 4,096 addresses (`MCP_OD_MAX_SCAN_ADDRESSES`), at most 8 scans run at once, and `timing_template` 5 needs `MCP_OD_NMAP_ALLOW_T5`.
- `mcp_od_nmap_ping_scan` takes `privileged` and `timing_template`.
- Targets that nmap skipped are reported as `warnings`.
- Each program that a tool runs gets a short list of environment variables and at most 1 MiB of output, and ends when the client cancels the call. At most 32 run at once.
