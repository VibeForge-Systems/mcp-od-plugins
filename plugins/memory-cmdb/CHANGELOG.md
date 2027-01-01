# memory-cmdb changelog

## 1.1.1

- The package now includes its license text and names its copyright holder and maintainers. No change to the tools.

## 1.1.0

The first release from this repository. It has the tools and behaviour of the `memory-cmdb` 1.0.0 that is
built into MCP Open Discovery at the time of this release.

An installed copy needs `PLUGIN_ALLOW_NATIVE=true` on the server, which the built-in one does not. The
[README](README.md) says why.

The marketplace also has an earlier `memory-cmdb` 1.0.0, from October 2026. Compared with that one:

- One item holds at most 256 KiB, and the store 10,000 items and 256 MiB. Each limit has a variable.
- `mcp_od_memory_query` returns up to 100 items, or `limit`, and `nextOffset` is the `offset` of the next page.
- `mcp_od_memory_migrate_from_filesystem` takes no `oldDataPath`. It reads `DATA_DIR/memory_data.json`, and imports all of it or nothing.
- `mcp_od_memory_rotate_key` takes no `newKey`.
- A write stores only the item that changed, and `memory_audit` keeps its newest 10,000 rows.
- The database is created with mode `0600`.
