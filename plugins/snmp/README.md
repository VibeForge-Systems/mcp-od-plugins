# snmp

Reads devices over SNMP v1, v2c and v3.

| Tool                              | What it does                                                     |
| --------------------------------- | ---------------------------------------------------------------- |
| `mcp_od_snmp_create_session`      | Open a session with a device                                     |
| `mcp_od_snmp_close_session`       | Close a session                                                  |
| `mcp_od_snmp_get`                 | Read OIDs                                                        |
| `mcp_od_snmp_get_next`            | Read the OIDs that follow                                        |
| `mcp_od_snmp_walk`                | Read a subtree                                                   |
| `mcp_od_snmp_table`               | Read a table                                                     |
| `mcp_od_snmp_discover`            | Find SNMP devices in a range                                     |
| `mcp_od_snmp_device_inventory`    | Show what a device is                                            |
| `mcp_od_snmp_interface_discovery` | List the interfaces of a device                                  |
| `mcp_od_snmp_system_health`       | Show the uptime of a device and the state of its interfaces      |
| `mcp_od_snmp_service_discovery`   | List the processes of a device. It does not read listening ports |
| `mcp_od_snmp_network_topology`    | Map the devices in a range                                       |

A range is at most a /24, unless `MCP_OD_MAX_SNMP_DISCOVERY_ADDRESSES` allows more, up to 4,096 addresses.
A result is at most 4 MiB long, which `MCP_OD_MAX_RESULT_BYTES` changes.

The server needs the Net-SNMP programs, in the package `snmp` on Debian and Ubuntu.
[Troubleshooting](https://github.com/VibeForge-Systems/mcp-open-discovery/blob/main/docs/TROUBLESHOOTING.md) says how the plugin finds them when the server runs
beside a container that has them.
