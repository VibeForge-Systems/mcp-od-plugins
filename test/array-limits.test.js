'use strict';

// Every array that a tool takes has a limit, and an array over it is refused before its elements are
// read. Without one, each wrong element of a large request costs an error object.

const assert = require('node:assert/strict');
const { before, test } = require('node:test');

const { toJsonSchemaCompat } = require('@modelcontextprotocol/sdk/server/zod-json-schema-compat.js');

const { pluginNames } = require('../scripts/build.js');
const { jsonSchemaToZod } = require('../plugins/openapi-bridge/dist/schema-translator.js');
const { captureTypedPlugin } = require('./helpers/plugins.js');

const oversized = new Array(2_000_000).fill(1);
let tools;

/** Every array in a JSON Schema, as [path, schema]. */
function arraysIn(schema, path) {
  if (!schema || typeof schema !== 'object') return [];
  const here = [schema.type].flat().includes('array') ? [[path, schema]] : [];
  return [...here, ...Object.entries(schema).flatMap(([key, value]) => arraysIn(value, `${path}/${key}`))];
}

before(async () => {
  tools = (await Promise.all(pluginNames().map(captureTypedPlugin))).flatMap((plugin) => plugin.tools);
});

test('every array that a tool takes has a limit', () => {
  const arrays = tools.flatMap(({ name, inputSchema }) =>
    arraysIn(toJsonSchemaCompat(inputSchema, { pipeStrategy: 'input' }), name),
  );
  const paths = arrays.map(([path]) => path);
  // Not finding these would mean that the search is broken.
  for (const known of ['mcp_od_snmp_get/properties/oids', 'mcp_od_zabbix_get_alerts/properties/eventIds']) {
    assert.ok(paths.includes(known), known);
  }
  assert.deepEqual(
    arrays.filter(([, schema]) => typeof schema.maxItems !== 'number').map(([path]) => path),
    [],
  );
});

test('an array over the limit costs one error', () => {
  const { inputSchema } = tools.find((tool) => tool.name === 'mcp_od_snmp_get');
  assert.equal(inputSchema.safeParse({ sessionId: 's', oids: oversized }).error.issues.length, 1);
});

test('openapi-bridge keeps the limit that a document sets', () => {
  const schema = jsonSchemaToZod({ type: 'array', items: { type: 'string' }, maxItems: 3 });
  assert.ok(schema.safeParse(['a', 'b', 'c']).success);
  assert.equal(schema.safeParse(oversized).error.issues.length, 1);
});
