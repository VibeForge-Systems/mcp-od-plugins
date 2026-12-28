# net-utils

Network discovery and diagnostic tools for MCP Open Discovery.

| Tool                  | What it does                                     | Program it runs |
| --------------------- | ------------------------------------------------ | --------------- |
| `mcp_od_net_ping`     | Ping a host                                      | `ping`          |
| `mcp_od_net_wget`     | Fetch an HTTP or HTTPS URL, up to 2 MiB          | none            |
| `mcp_od_net_nslookup` | Look up DNS records                              | none            |
| `mcp_od_net_netstat`  | List connections and listening ports             | `netstat`       |
| `mcp_od_net_telnet`   | Test whether a TCP port answers                  | none            |
| `mcp_od_net_route`    | Show the routing table, or the route to one host | `route`, `ip`   |
| `mcp_od_net_ifconfig` | Show the network interfaces                      | `ifconfig`      |
| `mcp_od_net_arp`      | Show the ARP table                               | `arp`           |
| `mcp_od_net_whois`    | Look up a domain, IP address or AS number        | `whois`         |

On Debian and Ubuntu the programs are in the packages `iputils-ping`, `iproute2`, `net-tools` and
`whois`. On Linux, `ip` finds the route to one host.

On Windows the tools use the Windows commands instead, and WHOIS asks `rdap.org`. A route to one host
is then a trace with `tracert`. The options `listening` and `programs` of `mcp_od_net_netstat`, and
`interface` of `mcp_od_net_ifconfig`, have no effect there.

The tools run on the server and reach whatever it can reach. Set `MCP_OD_FETCH_PUBLIC_ONLY=on` on the
server to limit `mcp_od_net_wget` to the public internet.
