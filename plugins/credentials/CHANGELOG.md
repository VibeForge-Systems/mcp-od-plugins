# credentials changelog

## 1.2.1

- The package now includes its license text and names its copyright holder and maintainers. No change to the tools.

## 1.2.0

Before you update:

- `MCP_CREDS_KEY` must be exactly one key: 32 bytes in base64, as `openssl rand -base64 32` prints. White space around it is ignored. With anything else, such as quotes or a comment, the plugin does not start. The extra characters were ignored before, so remove them and the key stays the same.
- Update this plugin and `proxmox` in any order. They keep working together on one store meanwhile. Do not leave one behind: the lock below protects the store fully only when both have it.
- [Migrate the store](https://github.com/VibeForge-Systems/mcp-open-discovery/blob/main/docs/OPERATIONS.md#protecting-the-credential-store-against-changes-on-disk) only when both are at 1.2.0 on every server that uses it. An older plugin fails on a migrated store and changes nothing in it. The command, `scripts/creds-store.js`, comes with the server; a server without that file cannot migrate a store.
- A secret in the AES-256-CBC format of very early versions is read by the migration only. Migrate, or enter it again with `mcp_od_credentials_update`.

Changes:

- Two processes no longer write the credential store at once after its lock is released or broken, which could lose one of two updates. While another process holds the lock, the server goes on with other calls.
- The plugin also reads a store that was migrated to the format that shows changes made on disk. It writes the format it finds, and never converts a store itself. In a migrated store, a record that was changed outside the server is not used. `mcp_od_credentials_list` marks it `unverified`, and `mcp_od_credentials_remove` removes it.
- A key rotation that cannot read a secret names the credential and the field, and changes nothing.
- A stored value with a shortened authentication tag is refused.

## 1.1.0

The first release from this repository. It has the tools and behaviour of the `credentials` 1.0.0 that is
built into MCP Open Discovery at the time of this release.

The marketplace also has an earlier `credentials` 1.0.0, from October 2026. Compared with that one:

- `mcp_od_credentials_get` always masks secrets. The new tool `mcp_od_credentials_reveal` returns them, and exists only when `MCP_CREDS_ALLOW_REVEAL` is on. It is off by default.
- `mcp_od_credentials_update` needs every stored secret in the same call when it changes where the credential is sent, or turns `verify_ssl` off.
- A `url` must be `https://` without a user name or password. Ids and field lengths are limited, and a store holds at most 1,000 credentials.
- The store and the key file survive a crash and two writers at once, and an interrupted key rotation is finished or undone at the next use.
- The audit log names the caller and the plugin on each line, and is rotated at 10 MiB.
