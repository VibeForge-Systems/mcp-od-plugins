# zabbix

Reads hosts, metrics, problems and events from Zabbix 6.0 to 8.0. It changes nothing there.

| Tool                          | What it does                |
| ----------------------------- | --------------------------- |
| `mcp_od_zabbix_host_discover` | List the hosts              |
| `mcp_od_zabbix_get_metrics`   | Show the metrics of hosts   |
| `mcp_od_zabbix_get_alerts`    | List the alerts             |
| `mcp_od_zabbix_get_inventory` | Show the inventory of hosts |
| `mcp_od_zabbix_get_problems`  | List the open problems      |
| `mcp_od_zabbix_get_events`    | List the events             |
| `mcp_od_zabbix_get_triggers`  | List the triggers           |

Set `ZABBIX_BASE_URL`, `ZABBIX_USERNAME` and `ZABBIX_PASSWORD` on the server. That login is sent only to
`ZABBIX_BASE_URL`. A call may name another server when it brings its own user name and password.
With discovery claims on, such a server's answers become claims only when `CLAIMS_ALLOW_CALLER_SOURCES` is on.

A release runs inside the server's process. The copy that is built into the server runs in the server's
plugin sandbox when `MCPOD_SANDBOX_TIER` selects it.
