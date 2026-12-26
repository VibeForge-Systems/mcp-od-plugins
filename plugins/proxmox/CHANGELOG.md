# proxmox changelog

## 1.1.0

The first release from this repository. It has the tools and behaviour of the `proxmox` 1.0.0 that is
built into MCP Open Discovery at the time of this release.

The marketplace also has an earlier `proxmox` 1.0.0, from October 2026. Compared with that one:

- It takes the same lock on the credential store as the current `credentials` plugin.
- A call without `creds_id` is refused when more than one stored credential is for Proxmox.
- A credential is used only when it names port 8006, or has `proxmox` in its id or notes.
- `node` and `vmid` must be in the formats that the Proxmox VE API declares.
- Each use of a credential is recorded in the audit log before the connection is made.
- Secrets are removed from what a server answers, and a call ends after 30 seconds or 16 MiB.
