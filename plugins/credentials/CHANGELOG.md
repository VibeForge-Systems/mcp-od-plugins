# credentials changelog

## 1.1.1

- Two processes no longer write the credential store at once after its lock is released or broken. A process that waited for the lock could take a lock released at that moment for a stale one and move aside the lock that another process had just taken, and one of two updates was then lost. Update the `proxmox` plugin to 1.1.1 as well: both take this lock.

## 1.1.0

The first release from this repository. It has the tools and behaviour of the `credentials` 1.0.0 that is
built into MCP Open Discovery at the time of this release.

The marketplace also has an earlier `credentials` 1.0.0, from October 2026. Compared with that one:

- `mcp_od_credentials_get` always masks secrets. The new tool `mcp_od_credentials_reveal` returns them, and exists only when `MCP_CREDS_ALLOW_REVEAL` is on. It is off by default.
- `mcp_od_credentials_update` needs every stored secret in the same call when it changes where the credential is sent, or turns `verify_ssl` off.
- A `url` must be `https://` without a user name or password. Ids and field lengths are limited, and a store holds at most 1,000 credentials.
- The store and the key file survive a crash and two writers at once, and an interrupted key rotation is finished or undone at the next use.
- The audit log names the caller and the plugin on each line, and is rotated at 10 MiB.
