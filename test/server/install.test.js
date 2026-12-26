'use strict';

// Installs each archive into a real MCP Open Discovery server, as an operator would, and calls a tool
// over MCP. OD_SERVER_DIR is a built checkout of the server at the commit in server.json; the default
// is ../mcp-open-discovery.
//
// The marketplace signs a release once it is approved. Here a key made for the run signs it instead.

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');

const AdmZip = require('adm-zip');

const { pluginNames } = require('../../scripts/build.js');

const ROOT = path.resolve(__dirname, '../..');
const SERVER = path.resolve(process.env.OD_SERVER_DIR ?? path.join(ROOT, '..', 'mcp-open-discovery'));
const KEY_ID = 'test-key';
const keys = crypto.generateKeyPairSync('ed25519');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'od-server-'));

Object.assign(process.env, {
  DATA_DIR: dir,
  PLUGIN_DB_PATH: path.join(dir, 'plugin_store.db'),
  PLUGINS_ROOT: path.join(dir, 'plugins'),
  PLUGIN_STAGING_DIR: path.join(dir, 'staging'),
  VIBEFORGE_PUBLIC_KEY_ID: KEY_ID,
  VIBEFORGE_PUBLIC_KEY_PEM: keys.publicKey.export({ type: 'spki', format: 'pem' }),
});

/** One tool call per plugin that needs nothing outside this machine, and what it must answer. */
const listener = net.createServer((socket) => socket.end());
const CALLS = {
  'net-utils': () => ({
    name: 'mcp_od_net_telnet',
    arguments: { host: '127.0.0.1', port: listener.address().port, response_format: 'json' },
    expected: { reachable: true },
  }),
};

function archive(name, version, signed) {
  const zip = new AdmZip(path.join(ROOT, 'build', `${name}@${version}.zip`));
  const manifest = JSON.parse(zip.readAsText('mcp-plugin.json'));
  if (signed) {
    const signature = crypto.sign(null, Buffer.from(manifest.dist.hash), keys.privateKey).toString('base64');
    manifest.signatures = [{ alg: 'Ed25519', keyId: KEY_ID, signature }];
    zip.updateFile('mcp-plugin.json', Buffer.from(JSON.stringify(manifest)));
  }
  const file = path.join(dir, `${name}-${signed ? 'signed' : 'unsigned'}.zip`);
  zip.writeZip(file);
  return file;
}

let manager;
let db;
let connect;

before(async () => {
  const head = execFileSync('git', ['-C', SERVER, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  assert.equal(head, require('../../server.json').commit, `${SERVER} is not at the commit in server.json`);

  await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve));
  process.chdir(SERVER);
  const theirs = createRequire(path.join(SERVER, 'package.json'));
  const { McpServer } = theirs('@modelcontextprotocol/sdk/server/mcp.js');
  const { Client } = theirs('@modelcontextprotocol/sdk/client/index.js');
  const { InMemoryTransport } = theirs('@modelcontextprotocol/sdk/inMemory.js');
  const newServer = () =>
    new McpServer({ name: 'test', version: '1.0.0' }, { capabilities: { tools: {}, resources: {}, prompts: {} } });

  manager = theirs('./dist-ts/src/plugins/plugin-manager.js');
  db = theirs('./dist-ts/src/plugins/db/plugin-db.js');
  const registry = theirs('./dist-ts/src/plugins/plugin-registry.js');
  await registry.initialize(newServer());
  await registry.bootstrapBuiltinPlugins();
  connect = async () => {
    const server = newServer();
    await manager.attachSessionServer(server);
    const [here, there] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'test', version: '1.0.0' });
    await server.connect(there);
    await client.connect(here);
    return client;
  };
});

after(() => {
  listener.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

for (const name of pluginNames()) {
  const { version, capabilities } = require(`../../plugins/${name}/mcp-plugin.json`);
  const id = `${name}@${version}`;

  test(`${name}: the server refuses the archive without a signature`, async () => {
    await assert.rejects(manager.install(archive(name, version, false)), /Signature verification failed/);
    assert.ok(!db.getPlugin(id));
  });

  test(`${name}: the signed archive replaces the built-in, and its tools answer`, async () => {
    const builtin = db.getActivePlugins().find((plugin) => plugin.name === name);
    const before = (await (await connect()).listTools()).tools.filter((tool) => capabilities.tools.includes(tool.name));

    const signed = archive(name, version, true);
    if (builtin) await manager.update(name, signed, { actor: 'test' });
    else await manager.install(signed, { autoActivate: true });

    const row = db.getPlugin(id);
    assert.deepEqual([row.lifecycle_state, row.signature_verified, row.signer_key_id], ['active', 1, KEY_ID]);
    if (builtin) assert.equal(db.getPlugin(builtin.id).lifecycle_state, 'inactive');

    const client = await connect();
    const now = (await client.listTools()).tools.filter((tool) => capabilities.tools.includes(tool.name));
    assert.deepEqual(now.map((tool) => tool.name).sort(), [...capabilities.tools].sort());
    // A release may change its tools. Remove this once one does.
    if (builtin) assert.deepEqual(now, before);

    const { expected, ...call } = CALLS[name]();
    const answer = await client.callTool(call);
    assert.ok(!answer.isError, JSON.stringify(answer.content));
    for (const [key, value] of Object.entries(expected)) assert.deepEqual(answer.structuredContent[key], value, key);
  });
}
