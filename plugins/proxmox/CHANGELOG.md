# proxmox changelog

## 1.2.1

- The package now includes its license text and names its copyright holder and maintainers. No change to the tools.

## 1.2.0

Before you update:

- `MCP_CREDS_KEY` must be exactly one key: 32 bytes in base64, as `openssl rand -base64 32` prints. White space around it is ignored. With anything else, such as quotes or a comment, the plugin does not start. The extra characters were ignored before, so remove them and the key stays the same.
- Update this plugin and `credentials` in any order. They keep working together on one store meanwhile. Do not leave one behind: the lock below protects the store fully only when both have it.
- [Migrate the store](https://github.com/VibeForge-Systems/mcp-open-discovery/blob/main/docs/OPERATIONS.md#protecting-the-credential-store-against-changes-on-disk) only when both are at 1.2.0 on every server that uses it. An older plugin fails on a migrated store and changes nothing in it. The command, `scripts/creds-store.js`, comes with the server; a server without that file cannot migrate a store.
- A secret in the AES-256-CBC format of very early versions is read by the migration only. Migrate, or enter it again with `mcp_od_credentials_update`.

Changes:

- Two processes no longer write the credential store at once after its lock is released or broken, which could lose one of two updates. While another process holds the lock, the server goes on with other calls.
- The plugin also reads a store that was migrated to the format that shows changes made on disk. It writes the format it finds, and never converts a store itself. In a migrated store, a record that was changed outside the server is not used.
- An answer from Proxmox VE that lacks a record's id or state is refused, with the name of the field. Other fields may be missing, and show as a dash. A text in an answer is cut at 16,384 characters.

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
