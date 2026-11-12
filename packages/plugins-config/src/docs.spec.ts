// resolvePluginDocs against tmp-dir workspaces; an operator file lists each package, a preset or overlay flips enable.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { resolvePluginDocs } from './docs.js';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

type Files = Record<string, string>;

function tempDir(files: Files): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'hydraos-docs-')));
  dirs.push(dir);
  for (const [path, content] of Object.entries({ 'package.json': '{"name":"fixture","private":true}', ...files })) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

function docsPackage(
  name: string,
  id: string,
  { enable, label, dir = './docs' }: { enable?: boolean; label?: string; dir?: string } = {},
): Files {
  const root = `node_modules/${name}`;
  return {
    [`${root}/package.json`]: JSON.stringify({
      name,
      version: '1.0.0',
      hydraos: { id, enable, docs: { dir, ...(label === undefined ? {} : { label }) } },
    }),
    [`${root}/docs/index.mdx`]: '---\ntitle: Index\nsection: extend\n---\n',
  };
}

const operatorFile = (plugins: unknown[]): Files => ({ 'hydraos.config.json': JSON.stringify({ plugins }) });

const NO_ROOT = { HYDRAOS_PLUGIN_ROOT: '/nonexistent/hydraos-operator-root' };

function resolveIn(files: Files, env: NodeJS.ProcessEnv = {}) {
  const dir = tempDir(files);
  const docs = resolvePluginDocs({
    env: { ...NO_ROOT, ...env },
    cwd: dir,
    requireFn: createRequire(join(dir, 'package.json')),
  });
  return { docs, dir };
}

const ACME = '@acme/widgets';

describe('resolvePluginDocs', () => {
  it('returns nothing when no installed package declares docs', () => {
    expect(resolveIn({}).docs).toEqual([]);
  });

  it('returns the docs folder of an enabled package, labelled by id unless it names one', () => {
    const { docs, dir } = resolveIn({ ...docsPackage(ACME, 'acme-widgets'), ...operatorFile([{ package: ACME }]) });
    expect(docs).toEqual([
      { packageName: ACME, id: 'acme-widgets', label: 'acme-widgets', dir: join(dir, 'node_modules', ACME, 'docs') },
    ]);
    const labelled = resolveIn({
      ...docsPackage(ACME, 'acme-widgets', { label: 'Acme Widgets' }),
      ...operatorFile([{ package: ACME }]),
    });
    expect(labelled.docs[0]?.label).toBe('Acme Widgets');
  });

  it('leaves out a disabled package and takes it back when the overlay enables it', () => {
    const files = { ...docsPackage(ACME, 'acme-widgets', { enable: false }), ...operatorFile([{ package: ACME }]) };
    expect(resolveIn(files).docs).toEqual([]);
    expect(resolveIn(files, { HYDRAOS_PLUGIN_ACME_WIDGETS_ENABLED: 'true' }).docs).toHaveLength(1);
  });

  it('orders packages by plugin id', () => {
    const files = {
      ...docsPackage('@acme/zed', 'zed'),
      ...docsPackage('@acme/alpha', 'alpha'),
      ...operatorFile([{ package: '@acme/zed' }, { package: '@acme/alpha' }]),
    };
    expect(resolveIn(files).docs.map((entry) => entry.id)).toEqual(['alpha', 'zed']);
  });

  it('refuses a docs dir that is not a folder', () => {
    const files = { ...docsPackage(ACME, 'acme-widgets', { dir: './nope' }), ...operatorFile([{ package: ACME }]) };
    expect(() => resolveIn(files)).toThrow('@acme/widgets: docs dir ./nope is not a folder');
  });
});
