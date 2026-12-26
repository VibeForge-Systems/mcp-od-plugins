'use strict';

// What every plugin's archive must be.

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const AdmZip = require('adm-zip');

const { pluginNames } = require('../scripts/build.js');

const ROOT = path.resolve(__dirname, '..');

for (const name of pluginNames()) {
  const { version } = require(`../plugins/${name}/mcp-plugin.json`);
  const file = path.join(ROOT, 'build', `${name}@${version}.zip`);

  test(`${name}: the archive holds the manifest and dist/, and nothing else`, () => {
    const entries = new AdmZip(file).getEntries().map((entry) => entry.entryName);
    assert.deepEqual(
      entries.filter((entry) => !entry.startsWith('dist/')),
      ['mcp-plugin.json'],
    );
  });

  test(`${name}: the archive loads on its own`, () => {
    // Outside this folder, so that a package missing from the archive is not found here.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'od-plugin-'));
    try {
      new AdmZip(file).extractAllTo(dir);
      const packed = JSON.parse(fs.readFileSync(path.join(dir, 'mcp-plugin.json'), 'utf8'));
      // The server provides these, so this does too.
      for (const dependency of packed.hostDependencies ?? []) {
        fs.mkdirSync(path.join(dir, 'node_modules'), { recursive: true });
        fs.symlinkSync(
          path.join(ROOT, 'node_modules', dependency.name),
          path.join(dir, 'node_modules', dependency.name),
        );
      }
      const script = `
        const { entry } = require('./mcp-plugin.json');
        const names = [];
        const add = (name) => names.push(name);
        const server = { registerTool: add, registerPrompt: add, registerResource: add };
        Promise.resolve(require('./' + entry).createPlugin(server)).then(() => console.log(JSON.stringify(names)));`;
      const names = JSON.parse(
        execFileSync(process.execPath, ['-e', script], {
          cwd: dir,
          encoding: 'utf8',
          env: { ...process.env, DATA_DIR: path.join(dir, 'data') },
        }),
      );
      const { tools = [], prompts = [], resources = [] } = packed.capabilities;
      assert.deepEqual(names.sort(), [...tools, ...prompts, ...resources].sort());
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test(`${name}: a second build writes the same bytes, whatever the time zone and system`, () => {
    // adm-zip looks at the platform once, when it loads. The compiler runs in a process of its own.
    const other = process.platform === 'win32' ? 'linux' : 'win32';
    const script = `
      const real = Object.getOwnPropertyDescriptor(process, 'platform');
      Object.defineProperty(process, 'platform', { ...real, value: '${other}' });
      require('adm-zip');
      Object.defineProperty(process, 'platform', real);
      process.stdout.write(require('./scripts/build.js').buildPlugin(${JSON.stringify(name)}).archive)`;
    const options = { cwd: ROOT, env: { ...process.env, TZ: 'Asia/Tokyo' }, maxBuffer: 64 * 1024 * 1024 };
    const again = execFileSync(process.execPath, ['-e', script], options);
    assert.ok(again.equals(fs.readFileSync(file)));
  });

  test(`${name}: the changelog starts with this version`, () => {
    const changelog = fs.readFileSync(path.join(ROOT, 'plugins', name, 'CHANGELOG.md'), 'utf8');
    assert.equal(/^## (\S+)/m.exec(changelog)?.[1], version);
  });
}
