'use strict';

// What every plugin's archive must be.

const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const AdmZip = require('adm-zip');

const { inCaretRange, pluginNames } = require('../scripts/build.js');

const ROOT = path.resolve(__dirname, '..');

test('a package from the server must be in the range the manifest names', () => {
  for (const [version, range, expected] of [
    ['12.11.1', '^12.8.0', true],
    ['12.8.0', '^12.8.0', true],
    ['12.8.0', '^12.8.1', false],
    ['13.0.0', '^12.8.0', false],
    ['12.11.1', '^99.0.0', false],
    ['12.11.1', 'latest', false],
    ['12.11.1', '12.11.1', false],
  ]) {
    assert.equal(inCaretRange(version, range), expected, `${version} in ${range}`);
  }
});

test('the build refuses a manifest that does not fit its code', () => {
  const file = path.join(ROOT, 'plugins/memory-cmdb/mcp-plugin.json');
  for (const [change, message] of [
    [{ entry: 'dist/missing.js' }, /names as the entry/],
    [{ hostDependencies: [] }, /its hostDependencies are/],
    [{ hostDependencies: [{ name: 'better-sqlite3', version: '^99.0.0' }] }, /does not satisfy/],
  ]) {
    const script = `
      const fs = require('node:fs');
      const read = fs.readFileSync;
      fs.readFileSync = (name, ...rest) =>
        name === ${JSON.stringify(file)}
          ? JSON.stringify({ ...JSON.parse(read(name, 'utf8')), ...${JSON.stringify(change)} })
          : read(name, ...rest);
      require('./scripts/build.js').buildPlugin('memory-cmdb');`;
    const { status, stderr } = spawnSync(process.execPath, ['-e', script], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(status, 1);
    assert.match(stderr, message);
  }
});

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

  test(`${name}: the archive has its license text, and names its copyright holder, source and maintainers`, () => {
    const zip = new AdmZip(file);
    const packed = JSON.parse(zip.readAsText('mcp-plugin.json'));
    const text = zip.readFile('dist/LICENSE');
    assert.ok(text, 'dist/LICENSE is missing');
    assert.ok(text.equals(fs.readFileSync(path.join(ROOT, 'LICENSE'))), 'dist/LICENSE differs from LICENSE');
    const inDist = zip.getEntries().filter((entry) => entry.entryName.startsWith('dist/'));
    assert.equal(packed.dist.fileCount, inDist.length);

    // The license of the text above, and this repository.
    assert.equal(packed.license, 'MPL-2.0');
    assert.equal(packed.repository, 'https://github.com/VibeForge-Systems/mcp-od-plugins');
    assert.match(packed.copyright ?? '', /^\S(.{0,118}\S)?$/);
    assert.doesNotMatch(packed.copyright, /copyright|©|\(c\)|\b\d{4}\b/i, 'copyright is only a name');

    const { maintainers } = packed;
    assert.ok(Array.isArray(maintainers) && maintainers.length >= 1 && maintainers.length <= 20, 'maintainers');
    for (const { name: maintainer, url, ...rest } of maintainers) {
      assert.match(maintainer ?? '', /^\S(.{0,98}\S)?$/);
      if (url !== undefined) assert.match(url, /^https:\/\/\S{1,192}$/);
      assert.deepEqual(rest, {}, 'a maintainer has a name and a url, and nothing else');
      // A published version never changes, so an address in it could not be taken back.
      assert.doesNotMatch(`${maintainer} ${url}`, /[^\s@/]@[^\s@/]/, 'a maintainer has no email address');
    }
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
          env: { PATH: process.env.PATH, DATA_DIR: path.join(dir, 'data') },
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
