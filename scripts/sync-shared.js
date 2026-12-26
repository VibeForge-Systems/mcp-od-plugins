#!/usr/bin/env node
'use strict';

// A plugin is packaged on its own, so it cannot import from outside its folder. Each plugin holds a
// copy of the shared modules it uses, and this script keeps the copies equal.
//
//   node scripts/sync-shared.js                 write shared/<name>.ts over every plugin's src/<name>.ts
//   node scripts/sync-shared.js --check         fail when a copy differs
//   node scripts/sync-shared.js --check-server  fail when shared/ differs from the pinned server's modules

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const { commit } = require('../server.json');

/** Everything after the comment at the top, which names files of its own repository. */
function withoutHeader(text) {
  const lines = text.split('\n');
  return lines.slice(lines.findIndex((line) => !line.startsWith('//'))).join('\n');
}

const mode = process.argv[2];
if (![undefined, '--check', '--check-server'].includes(mode)) {
  console.error(`Unknown option ${mode}`);
  process.exit(2);
}

const problems = [];
const covered = [];
const modules = fs.readdirSync(path.join(ROOT, 'shared')).filter((file) => file.endsWith('.ts'));

for (const file of modules) {
  const canonical = fs.readFileSync(path.join(ROOT, 'shared', file), 'utf8');
  if (mode === '--check-server') {
    const server = path.resolve(process.env.OD_SERVER_DIR ?? path.join(ROOT, '..', 'mcp-open-discovery'));
    const name = `plugins/scripts/${file.replace(/\.ts$/, '-canonical.ts')}`;
    const theirs = execFileSync('git', ['-C', server, 'show', `${commit}:${name}`], { encoding: 'utf8' });
    if (withoutHeader(theirs) !== withoutHeader(canonical)) {
      problems.push(`shared/${file} differs from the server's ${name}`);
    }
    covered.push(file);
    continue;
  }
  const copies = fs
    .readdirSync(path.join(ROOT, 'plugins'))
    .map((plugin) => path.join('plugins', plugin, 'src', file))
    .filter((copy) => fs.existsSync(path.join(ROOT, copy)));
  if (copies.length === 0) problems.push(`shared/${file} is used by no plugin`);
  for (const copy of copies) {
    if (fs.readFileSync(path.join(ROOT, copy), 'utf8') === canonical) continue;
    if (mode === '--check') problems.push(`${copy} differs from shared/${file}. Run: node scripts/sync-shared.js`);
    else fs.writeFileSync(path.join(ROOT, copy), canonical);
  }
  covered.push(...copies);
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`Shared modules in sync: ${covered.join(', ')}`);
