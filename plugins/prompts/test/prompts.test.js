'use strict';

// Every prompt answers without arguments, and puts the arguments it takes into its text.

const assert = require('node:assert/strict');
const { test } = require('node:test');

const { z } = require('zod');

const { captureTypedPlugin } = require('../../../test/helpers/plugins.js');

test('every prompt answers, and uses each argument it takes', async () => {
  const { prompts } = await captureTypedPlugin('prompts');
  assert.equal(prompts.length, 6);
  for (const { name, description, argsSchema, handler } of prompts) {
    assert.ok(description, name);
    const fields = Object.keys(argsSchema);
    assert.ok(fields.length > 0, name);
    // persistCiMap is a yes or no. MCP sends every prompt argument as text.
    const given = Object.fromEntries(fields.map((field) => [field, field === 'persistCiMap' ? 'yes' : `<${field}>`]));
    const args = z.object(argsSchema).parse(given);
    const { messages } = await handler(args);
    assert.equal(messages[0].role, 'user', name);
    for (const field of fields.filter((field) => field !== 'persistCiMap')) {
      assert.ok(messages[0].content.text.includes(`<${field}>`), `${name}: ${field}`);
    }
    if (fields.includes('persistCiMap')) {
      const declined = await handler(z.object(argsSchema).parse({ ...given, persistCiMap: 'no' }));
      assert.notEqual(declined.messages[0].content.text, messages[0].content.text);
    }
    const plain = (await handler({})).messages[0].content.text;
    assert.ok(plain.length > 200 && !plain.includes(': undefined'), name);
  }
});
