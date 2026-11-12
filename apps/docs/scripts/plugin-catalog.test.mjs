import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { checkCatalog, DOC, END, START, writeCatalog } from './plugin-catalog.mjs';

const roots = [];

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const nomad = { name: '@hydrahost/plugin-nomad', hydraos: { id: 'nomad', backend: '.', enable: false } };
const webvm = { name: '@hydrahost/plugin-webvm-terminal', hydraos: { id: 'webvm-terminal', backend: '.' } };
const netbird = {
  name: '@hydrahost/plugin-netbird-zone-access',
  hydraos: { id: 'netbird-zone-access', backend: '.', enable: 'when-configured' },
};
const mailgun = {
  name: '@hydrahost/plugin-email-mailgun',
  hydraos: { id: 'email-mailgun', backend: '.', enable: 'when-configured' },
};
const ufm = { name: '@hydrahost/plugin-ufm', hydraos: { id: 'ufm', backend: '.', enable: false } };
const helloWorld = { name: '@hydrahost/plugin-hello-world', hydraos: { id: 'hello-world', backend: '.' } };
const keyless = { name: '@hydrahost/plugin-keyless' };

function write(root, file, content) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`);
}

function tree({ publicPaths, dependencies, plugins }) {
  const root = mkdtempSync(join(tmpdir(), 'plugin-catalog-'));
  roots.push(root);
  if (publicPaths !== undefined) write(root, '.public-paths', `${publicPaths.join('\n')}\n`);
  write(root, 'packages/plugins-config/package.json', {
    name: '@hydrahost/plugins-config',
    dependencies: { '@hydrahost/plugin-sdk': 'workspace:*' },
    optionalDependencies: Object.fromEntries(dependencies.map((name) => [name, 'workspace:*'])),
  });
  for (const [dir, pkg] of Object.entries(plugins)) write(root, `packages/plugins/${dir}/package.json`, pkg);
  write(root, DOC, `# Installing plugins\n\nBefore.\n\n${START}\n\n${END}\n\nAfter.\n`);
  return root;
}

function tableRows(root) {
  const doc = readFileSync(join(root, DOC), 'utf8');
  const lines = doc
    .slice(doc.indexOf(START), doc.indexOf(END))
    .split('\n')
    .filter((line) => line.startsWith('|'));
  return {
    lines,
    rows: lines.slice(2).map((line) =>
      line
        .slice(1, -1)
        .split('|')
        .map((cell) => cell.trim()),
    ),
  };
}

test('writes one row per public plugin package with a hydraos key', () => {
  const root = tree({
    publicPaths: [
      'packages/plugins/nomad',
      'packages/plugins/webvm-terminal/',
      'packages/plugins/netbird-zone-access',
      'packages/plugins/keyless',
    ],
    dependencies: [nomad.name, webvm.name, netbird.name, keyless.name],
    plugins: { nomad, 'webvm-terminal': webvm, 'netbird-zone-access': netbird, keyless },
  });

  assert.equal(writeCatalog(root), true);

  const { lines, rows } = tableRows(root);
  assert.deepEqual(rows, [
    [
      '`netbird-zone-access`',
      '`@hydrahost/plugin-netbird-zone-access`',
      'When configured',
      '`HYDRAOS_PLUGIN_NETBIRD_ZONE_ACCESS_ENABLED`',
    ],
    ['`nomad`', '`@hydrahost/plugin-nomad`', 'Off', '`HYDRAOS_PLUGIN_NOMAD_ENABLED`'],
    ['`webvm-terminal`', '`@hydrahost/plugin-webvm-terminal`', 'On', '`HYDRAOS_PLUGIN_WEBVM_TERMINAL_ENABLED`'],
  ]);
  assert.equal(new Set(lines.map((line) => line.length)).size, 1);
  assert.match(readFileSync(join(root, DOC), 'utf8'), /^# Installing plugins\n\nBefore\.\n\n[\s\S]*\n\nAfter\.\n$/);
});

test('leaves a private package out', () => {
  const root = tree({
    publicPaths: ['packages/plugins', '!packages/plugins/ufm', '!packages/plugins/email-mailgun/package.json'],
    dependencies: [nomad.name, mailgun.name, ufm.name],
    plugins: { nomad, 'email-mailgun': mailgun, ufm },
  });

  writeCatalog(root);

  assert.deepEqual(
    tableRows(root).rows.map((row) => row[0]),
    ['`nomad`'],
  );
});

test('leaves out a package that plugins-config does not depend on', () => {
  const root = tree({
    publicPaths: ['packages/plugins/nomad', 'packages/plugins/hello-world'],
    dependencies: [nomad.name],
    plugins: { nomad, 'hello-world': helloWorld },
  });

  writeCatalog(root);

  assert.deepEqual(
    tableRows(root).rows.map((row) => row[0]),
    ['`nomad`'],
  );
});

test('treats every package as public when .public-paths is absent', () => {
  const root = tree({
    publicPaths: undefined,
    dependencies: [nomad.name, mailgun.name],
    plugins: { nomad, 'email-mailgun': mailgun },
  });

  writeCatalog(root);

  assert.deepEqual(
    tableRows(root).rows.map((row) => row[0]),
    ['`email-mailgun`', '`nomad`'],
  );
});

test('fails the check when the table drifts from the keys', () => {
  const root = tree({
    publicPaths: ['packages/plugins/nomad'],
    dependencies: [nomad.name],
    plugins: { nomad },
  });

  assert.equal(checkCatalog(root), false);
  writeCatalog(root);
  assert.equal(checkCatalog(root), true);
  assert.equal(writeCatalog(root), false);

  write(root, 'packages/plugins/nomad/package.json', { ...nomad, hydraos: { ...nomad.hydraos, enable: true } });
  assert.equal(checkCatalog(root), false);
});

test('fails naming the document when a marker is missing', () => {
  const root = tree({ publicPaths: [], dependencies: [], plugins: {} });
  write(root, DOC, `# Installing plugins\n\n${START}\n`);

  assert.throws(() => checkCatalog(root), new RegExp(`installing-plugins\\.mdx.*plugin-catalog:end`));
});

test('keeps the committed catalog in step with the plugin keys', () => {
  assert.equal(checkCatalog(fileURLToPath(new URL('../../../', import.meta.url))), true);
});
