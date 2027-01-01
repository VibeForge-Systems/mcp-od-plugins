# snmp changelog

## 1.2.1

- The package now includes its license text and names its copyright holder and maintainers. No change to the tools.

## 1.2.0

- A result is at most 4 MiB long, and says when it was cut. `MCP_OD_MAX_RESULT_BYTES` changes that, from 65536 to 67108864. With another value every tool that asks a device is refused.
- `MCP_OD_MAX_SNMP_DISCOVERY_ADDRESSES` sets how many addresses `mcp_od_snmp_discover` and `mcp_od_snmp_network_topology` may cover, up to 4096. The default, 256, is a /24 as before.
- Results count the values a device sent without being asked for them, as `droppedVarbinds`.
- A session is checked again whenever it is used.
- The sessions are forgotten when the plugin is deactivated and when the server stops. This needs a server that calls `deactivatePlugin`; on an older one they end 10 minutes after their last use, as before.
- A program that is stopped for writing too much no longer fills the server's memory until it ends.

## 1.1.0

The first release from this repository. It has the tools and behaviour of the `snmp` 1.0.0 that is
built into MCP Open Discovery at the time of this release.

The marketplace also has an earlier `snmp` 1.0.0, from October 2026. Compared with that one:

- A host or OID that is not in its own format is refused, and so are SNMPv3 options that do not fit together.
- Results carry numeric OIDs and values, except in `mcp_od_snmp_table`, whose columns come from the MIB.
- `mcp_od_snmp_discover` and `mcp_od_snmp_network_topology` refuse a range larger than a /24.
- At most 256 sessions are open.
- Interface and process lists are empty when a device has no such table, where its error text was read as an entry.
- Each program that a tool runs gets a short list of environment variables and at most 1 MiB of output, and ends when the client cancels the call. At most 32 run at once.
