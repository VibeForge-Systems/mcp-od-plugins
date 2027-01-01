'use strict';

// Installs each archive into a real MCP Open Discovery server, as an operator would, and calls a tool
// over MCP. OD_SERVER_DIR is a built checkout of the server at the commit in server.json; the default
// is ../mcp-open-discovery.
//
// The marketplace signs a release once it is approved. Here a key made for the run signs it instead.

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');

const { pluginNames } = require('../../scripts/build.js');
const { startHttp } = require('../helpers/http_fixture.js');
const { installFakePrograms } = require('../helpers/plugins.js');
const { releaseSigner } = require('../helpers/release.js');

const ROOT = path.resolve(__dirname, '../..');
const SERVER = path.resolve(process.env.OD_SERVER_DIR ?? path.join(ROOT, '..', 'mcp-open-discovery'));
const signer = releaseSigner();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'od-server-'));

// The settings of whoever runs this must not reach the server, a database path least of all. NODE_ names
// include the one that the test runner talks to this file with.
for (const name of Object.keys(process.env)) {
  if (!/^(PATH|HOME|TMPDIR|OD_SERVER_DIR|NODE_.*)$/.test(name)) delete process.env[name];
}
Object.assign(process.env, {
  DATA_DIR: dir,
  PLUGIN_DB_PATH: path.join(dir, 'plugin_store.db'),
  PLUGINS_ROOT: path.join(dir, 'plugins'),
  PLUGIN_STAGING_DIR: path.join(dir, 'staging'),
  ...signer.env,
});

const listener = net.createServer((socket) => socket.end());
const programs = installFakePrograms({
  nmap: () => print('Nmap scan report for 127.0.0.1\nHost is up.\nNmap done: 1 IP address (1 host up)\n'),
});
let zabbix;
let prometheus;

const tool = (name, args, check) => async (client) => {
  const answer = await client.callTool({ name, arguments: { response_format: 'json', ...args } });
  check(answer.structuredContent, answer);
};
const assertGuide = async (client, uri, pattern) => {
  const { contents } = await client.readResource({ uri });
  assert.match(contents[0].text, pattern);
};
/** One call per plugin that needs nothing outside this machine, and what it must answer. */
const CALLS = {
  credentials: tool('mcp_od_credentials_list', {}, (data, answer) => {
    assert.ok(!answer.isError, JSON.stringify(answer.content));
    assert.ok(data);
  }),
  'memory-cmdb': tool('mcp_od_memory_stats', {}, (data, answer) => {
    assert.ok(!answer.isError, JSON.stringify(answer.content));
    assert.ok(data);
  }),
  'net-utils': (client) =>
    tool('mcp_od_net_telnet', { host: '127.0.0.1', port: listener.address().port }, (data) =>
      assert.equal(data.reachable, true),
    )(client),
  nmap: tool('mcp_od_nmap_ping_scan', { target: '127.0.0.1' }, (data, answer) => {
    assert.ok(!answer.isError, JSON.stringify(answer.content));
    assert.equal(programs.calls('nmap').length, 1);
  }),
  'openapi-bridge': tool('openapi_bridge_list_specs', {}, (data, answer) =>
    assert.ok(!answer.isError, JSON.stringify(answer.content)),
  ),
  prometheus: async (client) => {
    const { content, isError } = await client.callTool({ name: 'prometheus_query', arguments: { query: 'up' } });
    assert.ok(!isError, JSON.stringify(content));
    assert.equal(JSON.parse(content[0].text).result[0].value, 1);
    await assertGuide(client, 'prometheus://guides/promql-patterns', /^# PromQL patterns/);
  },
  prompts: async (client) => {
    const { messages } = await client.getPrompt({ name: 'capacity_planning', arguments: { timeframe: '9 months' } });
    assert.match(messages[0].content.text, /9 months/);
  },
  // Its own tests use a Proxmox server. Here there is no credential for one, and it says so.
  proxmox: tool('mcp_od_proxmox_list_nodes', {}, (data, answer) => {
    assert.equal(answer.isError, true);
    assert.match(answer.content[0].text, /No Proxmox credentials found/);
  }),
  snmp: async (client) => {
    const { structuredContent } = await client.callTool({
      name: 'mcp_od_snmp_create_session',
      arguments: { host: '127.0.0.1', response_format: 'json' },
    });
    assert.match(structuredContent.sessionId, /^[\w-]{36}$/);
  },
  'subnet-calculator': async (client) => {
    const { structuredContent } = await client.callTool({
      name: 'subnet_split',
      arguments: { cidr: '10.1.2.3/0', new_prefix: 1 },
    });
    assert.deepEqual(structuredContent, { subnets: ['0.0.0.0/1', '128.0.0.0/1'] });
    await assertGuide(client, 'subnet-calculator://guides/cidr-cheatsheet', /^# CIDR cheat sheet/);
  },
  zabbix: (client) =>
    tool(
      'mcp_od_zabbix_get_problems',
      { baseUrl: zabbix.url, username: 'reader', password: 'test' },
      (data, answer) => {
        assert.ok(!answer.isError, JSON.stringify(answer.content));
        assert.ok(zabbix.hits.some((hit) => JSON.parse(hit.body).method === 'problem.get'));
      },
    )(client),
};

const archive = (name, version, signed) => signer.write(dir, name, version, signed);

let manager;
let db;
let connect;

before(async () => {
  const head = execFileSync('git', ['-C', SERVER, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  assert.equal(head, require('../../server.json').commit, `${SERVER} is not at the commit in server.json`);

  await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve));
  zabbix = await startHttp((res, hit) => {
    const { id, method } = JSON.parse(hit.body);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ jsonrpc: '2.0', id, result: method === 'user.login' ? 'session' : [] }));
  });
  prometheus = await startHttp((res) => {
    const result = [{ metric: { __name__: 'up' }, value: [1_700_000_000, '1'] }];
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ status: 'success', data: { resultType: 'vector', result } }));
  });
  process.env.PROMETHEUS_URL = prometheus.url;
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

after(async () => {
  listener.close();
  programs.restore();
  await zabbix?.close();
  await prometheus?.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

for (const name of pluginNames()) {
  const { version, capabilities, hostDependencies = [] } = require(`../../plugins/${name}/mcp-plugin.json`);
  const native = hostDependencies.length > 0;
  const id = `${name}@${version}`;

  test(`${name}: the server refuses the archive without a signature`, async () => {
    await assert.rejects(manager.install(archive(name, version, false)), /Signature verification failed/);
    assert.ok(!db.getPlugin(id));
  });

  if (native) {
    test(`${name}: the server keeps the built-in one unless compiled code is allowed`, async () => {
      await assert.rejects(
        manager.update(name, archive(name, version, true), { actor: 'test' }),
        /PLUGIN_ALLOW_NATIVE/,
      );
      assert.deepEqual(
        db
          .getActivePlugins()
          .filter((plugin) => plugin.name === name)
          .map((plugin) => plugin.version),
        ['1.0.0'],
      );
    });
  }

  test(`${name}: the signed archive replaces the built-in, and answers`, async (t) => {
    if (native) {
      process.env.PLUGIN_ALLOW_NATIVE = 'true';
      t.after(() => delete process.env.PLUGIN_ALLOW_NATIVE);
    }
    const listed = async (client) => ({
      tools: (await client.listTools()).tools.filter((entry) => capabilities.tools?.includes(entry.name)),
      prompts: (await client.listPrompts()).prompts.filter((entry) => capabilities.prompts?.includes(entry.name)),
    });
    const builtin = db.getActivePlugins().find((plugin) => plugin.name === name);
    const before = await listed(await connect());

    const signed = archive(name, version, true);
    if (builtin) await manager.update(name, signed, { actor: 'test' });
    else await manager.install(signed, { autoActivate: true });

    const row = db.getPlugin(id);
    assert.deepEqual([row.lifecycle_state, row.signature_verified, row.signer_key_id], ['active', 1, signer.keyId]);
    if (builtin) assert.equal(db.getPlugin(builtin.id).lifecycle_state, 'inactive');

    const client = await connect();
    const now = await listed(client);
    for (const kind of ['tools', 'prompts']) {
      assert.deepEqual(now[kind].map((entry) => entry.name).sort(), [...(capabilities[kind] ?? [])].sort());
    }
    // A release may change its tools. Remove this once one does.
    if (builtin) assert.deepEqual(now.tools, before.tools);
    await CALLS[name](client);
  });
}
