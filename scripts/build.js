#!/usr/bin/env node
'use strict';

// Builds each plugin into build/<name>@<version>.zip: mcp-plugin.json and dist/, with the license of
// this repository as dist/LICENSE and the packages the plugin needs under dist/node_modules.
//
//   node scripts/build.js [plugin...]
//
// The same source gives the same dist.hash on every machine, and dist.hash is what the marketplace
// signs. The archive itself has fixed times and order too, so one Node.js version always writes the
// same bytes.

const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const { builtinModules } = require('node:module');
const path = require('node:path');

const AdmZip = require('adm-zip');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'build');
/** zip has no time zone, and adm-zip writes local time, so this is the same text everywhere. */
const ENTRY_TIME = new Date(2026, 0, 1);
/** The zip version, 2.0, and the system. adm-zip writes the system it runs on. */
const MADE_ON_UNIX = 0x0314;
/** Parts of a package that Node.js never loads. The package's own test loads what is left. */
const NOT_LOADED = { zod: ['src'] };

/** Compiled packages that the server lends to a plugin. The manifest names each one in hostDependencies. */
const FROM_SERVER = new Set(['better-sqlite3']);

/** The folders that hold a manifest. Git leaves the ignored dist/ of a plugin that another branch has. */
const pluginNames = () =>
  fs.readdirSync(path.join(ROOT, 'plugins')).filter((name) => {
    return fs.existsSync(path.join(ROOT, 'plugins', name, 'mcp-plugin.json'));
  });

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
const byteOrder = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b));

/** Every file under `dir` as { path, content }. A link or a special file is an error. */
function readTree(dir, prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const name = prefix + entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return readTree(full, `${name}/`);
    if (!entry.isFile()) throw new Error(`${full} is not a regular file`);
    return [{ path: name, content: fs.readFileSync(full) }];
  });
}

/** The packages that a file's require() and import name, comments left out. */
function packagesIn(file) {
  if (!/\.[cm]?js$/.test(file.path)) return [];
  return ts
    .preProcessFile(file.content.toString('utf8'), true, true)
    .importedFiles.map(({ fileName }) => fileName)
    .filter((name) => !name.startsWith('.') && !name.startsWith('node:') && !builtinModules.includes(name))
    .map((name) =>
      name
        .split('/')
        .slice(0, name.startsWith('@') ? 2 : 1)
        .join('/'),
    );
}

/**
 * The files of each named package and of the packages those depend on, under node_modules/, and the
 * names of the packages that the server provides instead.
 */
function vendor(names) {
  const files = [];
  const fromServer = [];
  const vendored = [];
  const done = new Set();
  const queue = [...names];
  while (queue.length > 0) {
    const name = queue.shift();
    if (done.has(name)) continue;
    done.add(name);
    if (FROM_SERVER.has(name)) {
      fromServer.push(name);
      continue;
    }
    vendored.push(name);
    const root = path.join(ROOT, 'node_modules', name);
    const { dependencies, optionalDependencies } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    queue.push(...Object.keys({ ...dependencies, ...optionalDependencies }));
    if (fs.existsSync(path.join(root, 'node_modules'))) {
      throw new Error(`${name} needs its own version of a package, which this build does not support`);
    }
    const left = NOT_LOADED[name] ?? [];
    for (const file of readTree(root)) {
      const segments = file.path.split('/');
      // The server refuses names that start with a dot.
      if (left.includes(segments[0]) || segments.some((segment) => segment.startsWith('.'))) continue;
      files.push({ ...file, path: `node_modules/${name}/${file.path}` });
    }
  }
  return { files, names: vendored.sort(), fromServer: fromServer.sort() };
}

/** Whether a release is in a range ^MAJOR.MINOR.PATCH. The server takes no other form, and no major 0. */
function inCaretRange(version, range) {
  if (!/^\^[1-9]\d*\.\d+\.\d+$/.test(range) || !/^\d+\.\d+\.\d+$/.test(version)) return false;
  const [have, want] = [version, range.slice(1)].map((text) => text.split('.').map(Number));
  return have[0] === want[0] && (have[1] > want[1] || (have[1] === want[1] && have[2] >= want[2]));
}

/** The mcpod-dist-v2 record, as the server's docs/PLUGIN_AUTHORING.md defines it. */
function distRecord(files) {
  const sorted = [...files].sort((a, b) => byteOrder(a.path, b.path));
  const lines = sorted.map((file) => `${sha256(file.content)} ${file.content.length} ${file.path}\n`);
  return {
    hash: `mcpod-dist-v2:${sha256(`mcpod-dist-v2\n${lines.join('')}`)}`,
    fileCount: sorted.length,
    totalBytes: sorted.reduce((total, file) => total + file.content.length, 0),
  };
}

/** Compiles one plugin and returns its archive, without writing it. */
function buildPlugin(name) {
  const dir = path.join(ROOT, 'plugins', name);
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'mcp-plugin.json'), 'utf8'));
  if (manifest.name !== name) throw new Error(`The manifest in plugins/${name} is named ${manifest.name}`);

  const dist = path.join(dir, 'dist');
  // tsc leaves the output of a deleted source file in place.
  fs.rmSync(dist, { recursive: true, force: true });
  execFileSync(process.execPath, [require.resolve('typescript/bin/tsc'), '-p', dir], { stdio: 'inherit' });

  const own = readTree(dist);
  const vendored = vendor(new Set(own.flatMap(packagesIn)));
  const declared = (manifest.hostDependencies ?? []).map((dependency) => dependency.name).sort();
  if (declared.join() !== vendored.fromServer.join()) {
    throw new Error(
      `${name} uses [${vendored.fromServer}] from the server, but its hostDependencies are [${declared}]`,
    );
  }
  for (const { name: dependency, version } of manifest.hostDependencies ?? []) {
    const have = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'node_modules', dependency, 'package.json'), 'utf8'),
    ).version;
    if (!inCaretRange(have, version)) {
      throw new Error(`${name} wants ${dependency} ${version}, which ${have} here does not satisfy`);
    }
  }
  // Under dist/, so that dist.hash covers it.
  const license = { path: 'LICENSE', content: fs.readFileSync(path.join(ROOT, 'LICENSE')) };
  const files = [...own, license, ...vendored.files];
  if (!files.some((file) => `dist/${file.path}` === manifest.entry)) {
    throw new Error(`${name} has no file ${manifest.entry}, which its manifest names as the entry`);
  }
  for (const file of files) {
    if (file.path.endsWith('.node')) throw new Error(`${file.path} is compiled for one platform`);
    if (!/^[\w@+-](?:[\w@+./-]*[\w@+-])?$/.test(file.path)) throw new Error(`The server refuses the name ${file.path}`);
  }

  const packed = {
    ...manifest,
    dist: distRecord(files),
    build: { bundledRuntimeDependencies: vendored.names },
  };
  const zip = new AdmZip();
  const add = (entry, content) => {
    zip.addFile(entry, content, '', 0o644);
    const { header } = zip.getEntry(entry);
    header.time = ENTRY_TIME;
    header.made = MADE_ON_UNIX;
  };
  add('mcp-plugin.json', Buffer.from(`${JSON.stringify(packed, null, 2)}\n`));
  for (const file of files) add(`dist/${file.path}`, file.content);
  return { id: `${name}@${manifest.version}`, manifest: packed, archive: zip.toBuffer() };
}

function main(names) {
  const all = pluginNames();
  fs.mkdirSync(OUT, { recursive: true });
  for (const name of names.length > 0 ? names : all) {
    if (!all.includes(name)) throw new Error(`There is no plugin named ${name}`);
    const { id, manifest, archive } = buildPlugin(name);
    fs.writeFileSync(path.join(OUT, `${id}.zip`), archive);
    console.log(`build/${id}.zip\n  sha256    ${sha256(archive)}\n  dist.hash ${manifest.dist.hash}`);
  }
}

module.exports = { inCaretRange, buildPlugin, pluginNames };

if (require.main === module) main(process.argv.slice(2));
