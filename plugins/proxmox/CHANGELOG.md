# proxmox changelog

## 1.1.1

- Two processes no longer write the credential store at once after its lock is released or broken. A process that waited for the lock could take a lock released at that moment for a stale one and move aside the lock that another process had just taken, and one of two updates was then lost. Update the `credentials` plugin to 1.1.1 as well: both take this lock.

## 1.1.0

The first release from this repository. It has the tools and behaviour of the `proxmox` 1.0.0 that is
built into MCP Open Discovery at the time of this release.

The marketplace also has an earlier `proxmox` 1.0.0, from October 2026. Compared with that one:

- It takes the same lock on the credential store as the current `credentials` plugin.
- A call without `creds_id` is refused when more than one stored credential is for Proxmox.
- A credential is used only when it names port 8006, or has `proxmox` in its id or notes.
- `node` and `vmid` must be in the formats that the Proxmox VE API declares.
- A use of a credential that cannot be recorded in the audit log is refused.
- Secrets are removed from what a server answers, and a call ends after 30 seconds or 16 MiB.
