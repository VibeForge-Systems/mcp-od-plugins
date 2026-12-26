# prompts

Prompts for infrastructure discovery.

| Prompt                       | What it does                            |
| ---------------------------- | --------------------------------------- |
| `cmdb_ci_classification`     | Classify configuration items for a CMDB |
| `network_topology_analysis`  | Analyse a network topology              |
| `security_assessment`        | Assess the security of an environment   |
| `capacity_planning`          | Plan capacity                           |
| `incident_response`          | Work through an incident                |
| `proxmox_cluster_validation` | Check a Proxmox cluster                 |

The plugin runs no programs, opens no connections and reads no files.

A release runs inside the server's process. The copy that is built into the server runs in the server's
plugin sandbox, unless `MCPOD_SANDBOX_TIER` says otherwise.
