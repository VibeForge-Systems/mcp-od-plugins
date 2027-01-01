# openapi-bridge changelog

## 1.2.1

- The package now includes its license text and names its copyright holder and maintainers. No change to the tools.

## 1.2.0

- The path of a document must not contain `*`.
- When no name like an operation's own is free after 1,000 tries, the operation gets no tool, and `openapi_bridge_status` says why.
- Text from a document is escaped in the markdown format.

## 1.1.0

The first release from this repository. It has the tools and behaviour of the `openapi-bridge` 0.1.0 that is
built into MCP Open Discovery at the time of this release.

The built-in copy has the version 0.1.0. This release has the version of the other plugins here, and
its manifest states the Node.js versions that the server supports. It was not in the marketplace
before.
