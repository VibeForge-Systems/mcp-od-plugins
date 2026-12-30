# nmap

Network scans with nmap.

| Tool                           | What it does                                       |
| ------------------------------ | -------------------------------------------------- |
| `mcp_od_nmap_ping_scan`        | Find the hosts that are up                         |
| `mcp_od_nmap_tcp_connect_scan` | Scan TCP ports with full connections               |
| `mcp_od_nmap_tcp_syn_scan`     | Scan TCP ports with SYN packets. Needs raw sockets |
| `mcp_od_nmap_udp_scan`         | Scan UDP ports. Needs raw sockets                  |
| `mcp_od_nmap_version_scan`     | Find the service and version behind each open port |

The server needs the `nmap` program, and root or `CAP_NET_RAW` for the scans that use raw sockets.
Scan only networks you are allowed to scan.

One call covers at most 4,096 addresses, which `MCP_OD_MAX_SCAN_ADDRESSES` changes. `timing_template`
5 needs `MCP_OD_NMAP_ALLOW_T5=on`. A result is at most 4 MiB long, which `MCP_OD_MAX_RESULT_BYTES` changes.
