# proxmox

Reads nodes, guests, storage and networks from Proxmox VE. It changes nothing there.

| Tool                                   | What it does                        |
| -------------------------------------- | ----------------------------------- |
| `mcp_od_proxmox_list_nodes`            | List the nodes                      |
| `mcp_od_proxmox_get_node_details`      | Show one node                       |
| `mcp_od_proxmox_list_vms`              | List the virtual machines of a node |
| `mcp_od_proxmox_get_vm_details`        | Show one virtual machine            |
| `mcp_od_proxmox_list_containers`       | List the containers of a node       |
| `mcp_od_proxmox_get_container_details` | Show one container                  |
| `mcp_od_proxmox_list_storage`          | List the storage of a node          |
| `mcp_od_proxmox_list_networks`         | List the networks of a node         |
| `mcp_od_proxmox_cluster_resources`     | List the resources of the cluster   |
| `mcp_od_proxmox_get_metrics`           | Show the metrics of a node or guest |

The plugin logs in with a credential from the store of the [credentials](../credentials/) plugin. It uses
one that names port 8006, or that has `proxmox` in its id or notes. Pass `creds_id` when there is more
than one.
