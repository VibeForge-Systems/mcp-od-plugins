# snmp changelog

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
