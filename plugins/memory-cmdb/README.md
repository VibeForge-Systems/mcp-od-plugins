# memory-cmdb

Keeps configuration items in a SQLite database. Values are stored as plain text, so keep secrets out.

| Tool                                    | What it does                                         |
| --------------------------------------- | ---------------------------------------------------- |
| `mcp_od_memory_get`                     | Read one item                                        |
| `mcp_od_memory_set`                     | Store an item                                        |
| `mcp_od_memory_merge`                   | Merge fields into an item                            |
| `mcp_od_memory_query`                   | List the items whose key matches a pattern, in pages |
| `mcp_od_memory_clear`                   | Delete the items                                     |
| `mcp_od_memory_stats`                   | Show the number of items, their size and the limits  |
| `mcp_od_memory_save`                    | Write changes to the database now                    |
| `mcp_od_memory_migrate_from_filesystem` | Import `DATA_DIR/memory_data.json`                   |
| `mcp_od_memory_rotate_key`              | Refuses, because nothing is encrypted                |

The plugin uses the server's own copy of `better-sqlite3`, a compiled package. The server does not
activate an installed plugin that does so unless `PLUGIN_ALLOW_NATIVE=true` is set, and that setting allows
compiled code in every installed plugin. The copy that is built into the server does not need it.

`MEMORY_DB_PATH`, `MEMORY_AUTO_SAVE`, `MEMORY_AUTO_SAVE_INTERVAL`, `MEMORY_MAX_VALUE_BYTES`,
`MEMORY_MAX_ITEMS` and `MEMORY_MAX_TOTAL_BYTES` change where it stores and how much.
