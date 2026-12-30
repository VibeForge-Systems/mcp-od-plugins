# credentials

Stores the credentials that other plugins use. Passwords, keys and tokens are encrypted with AES-256-GCM.
Ids, user names, URLs and notes are not, so keep secrets out of those.

| Tool                            | What it does                                                        |
| ------------------------------- | ------------------------------------------------------------------- |
| `mcp_od_credentials_add`        | Store a credential                                                  |
| `mcp_od_credentials_get`        | Show a credential, with its secrets masked                          |
| `mcp_od_credentials_list`       | List the stored credentials, without secrets                        |
| `mcp_od_credentials_update`     | Change a credential                                                 |
| `mcp_od_credentials_remove`     | Remove a credential                                                 |
| `mcp_od_credentials_rotate_key` | Encrypt every credential with a new key                             |
| `mcp_od_credentials_reveal`     | Return the secrets. Exists only when `MCP_CREDS_ALLOW_REVEAL` is on |

The store, its key and its audit log are in the server's `DATA_DIR`. `MCP_CREDS_KEY` sets the key
instead of the key file, and must be exactly one key in base64. The [proxmox](../proxmox/) plugin reads the
same store, so release the two together when `shared/creds-crypto.ts` changes.

A store can be [migrated](https://github.com/VibeForge-Systems/mcp-open-discovery/blob/main/docs/OPERATIONS.md#protecting-the-credential-store-against-changes-on-disk)
to a format that shows changes made on disk. Do that only when both plugins can read it, from 1.2.0 on.
