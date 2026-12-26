'use strict';

// Stand-ins for the external programs the plugins run. Each is a real executable
// in a temporary directory at the front of PATH, so a test sees the argument list and environment a
// real program would get. Every call is written to one log, a JSON line per call.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { z } = require('zod');

/**
 * `programs` maps a name to the source of a function `(args, env) => void`. It runs in its own
 * process and may use `fs`, `process` and `print`.
 */
function installFakePrograms(programs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'od-fake-programs-'));
  const log = path.join(dir, 'calls.log');
  fs.writeFileSync(log, '');
  for (const [name, run] of Object.entries(programs)) {
    const source = [
      `#!${process.execPath}`,
      "const fs = require('node:fs');",
      'const print = (text) => fs.writeSync(1, text);',
      'const args = process.argv.slice(2);',
      `fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ name: ${JSON.stringify(name)}, pid: process.pid, args, env: process.env }) + '\\n');`,
      `(${run.toString()})(args, process.env);`,
    ].join('\n');
    fs.writeFileSync(path.join(dir, name), source, { mode: 0o755 });
  }
  const realPath = process.env.PATH;
  process.env.PATH = `${dir}${path.delimiter}${realPath}`;
  return {
    dir,
    calls: (name) =>
      fs
        .readFileSync(log, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line))
        .filter((call) => name === undefined || call.name === name),
    reset: () => fs.writeFileSync(log, ''),
    restore: () => {
      process.env.PATH = realPath;
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Runs a built plugin's createPlugin and returns the tools it registers. */
async function loadPlugin(name) {
  const tools = new Map();
  const { createPlugin } = require(path.resolve(__dirname, '../../plugins', name, 'dist/index.js'));
  await createPlugin({
    registerTool: (tool, { inputSchema, ...config }, handler) =>
      tools.set(tool, { ...config, inputSchema: z.object(inputSchema), handler }),
  });
  return tools;
}

/** Calls a registered tool the way the server does: through its schema, then its handler. */
async function callTool(tools, name, input, extra) {
  const tool = tools.get(name);
  if (!tool) throw new Error(`${name} is not registered`);
  const parsed = tool.inputSchema.safeParse({ response_format: 'json', ...input });
  if (!parsed.success) {
    return { refused: parsed.error.issues.map((issue) => issue.message).join('; ') };
  }
  let response;
  try {
    response = await tool.handler(parsed.data, extra);
  } catch (error) {
    return { refused: error.message };
  }
  return response.isError ? { refused: response.content[0].text } : { data: response.structuredContent, response };
}

module.exports = { installFakePrograms, loadPlugin, callTool };
