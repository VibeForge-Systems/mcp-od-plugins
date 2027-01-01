# MCP Open Discovery plugins

Source for the plugins of [MCP Open Discovery](https://github.com/VibeForge-Systems/mcp-open-discovery).
Each plugin has its own folder, version and changelog, so it can be released without a server release.

| Plugin                                          | What it does                                                              |
| ----------------------------------------------- | ------------------------------------------------------------------------- |
| [credentials](plugins/credentials/)             | Stores the credentials that other plugins use, with the secrets encrypted |
| [memory-cmdb](plugins/memory-cmdb/)             | Keeps configuration items in a SQLite database                            |
| [net-utils](plugins/net-utils/)                 | Network discovery and diagnostic tools                                    |
| [nmap](plugins/nmap/)                           | Network scans with nmap                                                   |
| [openapi-bridge](plugins/openapi-bridge/)       | Turns the operations of OpenAPI 3 documents into tools                    |
| [prometheus](plugins/prometheus/)               | Queries Prometheus: PromQL, metrics, targets and alerts                   |
| [prompts](plugins/prompts/)                     | Prompts for infrastructure discovery                                      |
| [proxmox](plugins/proxmox/)                     | Reads nodes, guests, storage and networks from Proxmox VE                 |
| [snmp](plugins/snmp/)                           | Reads devices over SNMP v1, v2c and v3                                    |
| [subnet-calculator](plugins/subnet-calculator/) | Calculates and splits IPv4 subnets                                        |
| [zabbix](plugins/zabbix/)                       | Reads hosts, metrics, problems and events from Zabbix                     |

The server still has its own copy of each of these, under `plugins/src/`, until it ships the release from
here instead, except `prometheus` and `subnet-calculator`, which were never part of it. The `registry-tools`
and `marketplace` plugins stay in the server, because they manage it.

## Install a plugin

Releases are published in the MCP Open Discovery marketplace, which signs each one it approves. The
server installs a plugin only when it trusts the key that signed it.
[Plugin operations](https://github.com/VibeForge-Systems/mcp-open-discovery/blob/main/docs/PLUGIN_OPERATIONS.md)
explains how to trust a key, install a plugin and update one.

An archive built from this repository is not signed, so a server with the default settings refuses it.

## Build and test

You need Node.js 22.15 or later in the 22 line, or 24 or later.

```bash
npm ci
npm run check
```

`npm run check` checks the formatting and the shared modules, builds every plugin into `build/`, and
runs the tests. `npm run format` fixes the formatting.

`npm run test:server` builds the archives, installs them into a real server and calls their tools. It needs a
built checkout of the server at the commit in `server.json`, in `../mcp-open-discovery` or in the folder
that `OD_SERVER_DIR` names. CI runs both on every pull request.

## Layout

| Path              | What it holds                                                                  |
| ----------------- | ------------------------------------------------------------------------------ |
| `plugins/<name>/` | One plugin: its manifest, changelog, source and tests                          |
| `shared/`         | [Modules that several plugins use](shared/README.md), copied into each of them |
| `scripts/`        | The build, and the script that copies the shared modules                       |
| `server.json`     | The server version the plugins are tested against                              |

## Add or change a plugin

Every `mcp-plugin.json` states its license, copyright holder, source and maintainers. The marketplace
needs them for new uploads, and `npm run check` fails without them:

```json
"license": "MPL-2.0",
"copyright": "VibeForge Systems",
"repository": "https://github.com/VibeForge-Systems/mcp-od-plugins",
"maintainers": [{ "name": "VibeForge Systems", "url": "https://github.com/VibeForge-Systems" }]
```

- `copyright` is only the name of the holder, a person or an organisation, without "Copyright" or a year.
- A maintainer has a `name` and can have a `url` that starts with `https://`, and nothing else. Never add an
  email address: a published version cannot be changed, so it could not be taken back.

The package needs the text of the license too. The build puts [LICENSE](LICENSE) into every archive as
`dist/LICENSE`, so a plugin needs no copy of its own.

## Release a plugin

1. Set the new version in `plugins/<name>/mcp-plugin.json` and describe it in the plugin's
   `CHANGELOG.md`. A published version never changes, so every release needs a new one.
2. Merge the change, check out `main`, and run `npm ci && npm run check`.
3. Upload `build/<name>@<version>.zip` to the marketplace. The same source always gives the same
   `dist.hash`, which the build prints, so anyone can compare a release with this repository.

## Security

Report a vulnerability in private, as the server's
[security policy](https://github.com/VibeForge-Systems/mcp-open-discovery/blob/main/SECURITY.md) describes.

## License

[Mozilla Public License 2.0](LICENSE). Each archive holds this text, and the packages the plugin needs,
with their own licences.
