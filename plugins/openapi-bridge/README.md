# openapi-bridge

Turns the operations of OpenAPI 3 documents into tools.

| Tool                        | What it does                                    |
| --------------------------- | ----------------------------------------------- |
| `openapi_bridge_status`     | Show which documents loaded and which did not   |
| `openapi_bridge_list_specs` | List the documents and the tools made from them |

`OPENAPI_BRIDGE_CONFIG` names the documents, and each of their operations becomes a tool when the
plugin starts. [openapi-bridge specs](https://github.com/VibeForge-Systems/mcp-open-discovery/blob/main/docs/ENVIRONMENT_VARIABLES.md#openapi-bridge-specs)
describes the settings.

A release runs inside the server's process. The copy that is built into the server runs in the server's
plugin sandbox, unless `MCPOD_SANDBOX_TIER` says otherwise.
