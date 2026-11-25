// resolveBrand against tmp-dir workspaces and operator roots; a config layer lists each workspace brand.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import { type ResolvedBrand, resolveBrand } from './brand.js';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

type Files = Record<string, string>;

function tempDir(files: Files): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'hydraos-brand-')));
  dirs.push(dir);
  for (const [path, content] of Object.entries({ 'package.json': '{"name":"fixture","private":true}', ...files })) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

function brandPackage(
  name: string,
  id: string,
  { enable, ...brand }: { enable?: boolean | 'when-configured'; entry?: string; icons?: string } = {},
): Files {
  const dir = `node_modules/${name}`;
  return {
    [`${dir}/package.json`]: JSON.stringify({
      name,
      version: '1.0.0',
      hydraos: { id, enable, brand: { name: 'Acme', entry: './brand', ...brand } },
    }),
    [`${dir}/brand.js`]: 'module.exports = {};\n',
    [`${dir}/icons/favicon.ico`]: '',
  };
}

function preset(plugins: unknown[], prefer?: unknown): Files {
  return {
    'node_modules/@acme/preset/package.json': JSON.stringify({
      name: '@acme/preset',
      version: '1.0.0',
      main: 'p.json',
    }),
    'node_modules/@acme/preset/p.json': JSON.stringify({ plugins, ...(prefer === undefined ? {} : { prefer }) }),
  };
}

function operatorFile(plugins: unknown[]): Files {
  return { 'hydraos.config.json': JSON.stringify({ plugins }) };
}

const NO_ROOT = { HYDRAOS_PLUGIN_ROOT: '/nonexistent/hydraos-operator-root' };

function resolveIn(files: Files, env: NodeJS.ProcessEnv = {}): { brand: ResolvedBrand | null; dir: string } {
  const dir = tempDir(files);
  const brand = resolveBrand({
    env: { ...NO_ROOT, ...env },
    cwd: dir,
    requireFn: createRequire(join(dir, 'package.json')),
  });
  return { brand, dir };
}

const BRAND = '@acme/brand';
const listed = operatorFile([{ package: BRAND }]);
const recommendedPreset: Files = {
  'node_modules/@hydrahost/preset-recommended/package.json': JSON.stringify({
    name: '@hydrahost/preset-recommended',
    version: '1.0.0',
    main: 'preset.json',
  }),
  'node_modules/@hydrahost/preset-recommended/preset.json': JSON.stringify({ plugins: [] }),
};
const enabledByPreset = {
  ...brandPackage(BRAND, 'acme-brand', { enable: false }),
  ...preset([{ package: BRAND, enabled: true }]),
};

describe('resolveBrand', () => {
  it.each<[string, Files, NodeJS.ProcessEnv, boolean]>([
    ['no brand package is installed', {}, {}, false],
    ['the brand has enable: false', { ...brandPackage(BRAND, 'acme-brand', { enable: false }), ...listed }, {}, false],
    [
      'the overlay enables it',
      { ...brandPackage(BRAND, 'acme-brand', { enable: false }), ...listed },
      { HYDRAOS_PLUGIN_ACME_BRAND_ENABLED: 'true' },
      true,
    ],
    ['a base preset enables it', enabledByPreset, { HYDRAOS_BASE_PRESET: '@acme/preset' }, true],
    [
      'the operator file disables what the preset enables',
      { ...enabledByPreset, ...operatorFile([{ package: BRAND, enabled: false }]) },
      { HYDRAOS_BASE_PRESET: '@acme/preset' },
      false,
    ],
    [
      'HH_FORCE_BOSS swaps the preset for the recommended one',
      { ...enabledByPreset, ...recommendedPreset },
      { HYDRAOS_BASE_PRESET: '@acme/preset', HH_FORCE_BOSS: 'true' },
      false,
    ],
  ])('when %s', (_case, files, env, resolved) => {
    const { brand, dir } = resolveIn(files, env);
    const packageDir = join(dir, 'node_modules', BRAND);
    expect(brand).toEqual(
      resolved ? { packageName: BRAND, name: 'Acme', packageDir, entryPath: join(packageDir, 'brand.js') } : null,
    );
  });

  it('refuses a preset that still writes the pair form of prefer', () => {
    const files = {
      ...brandPackage('@acme/brand-a', 'brand-a'),
      ...brandPackage('@acme/brand-b', 'brand-b'),
      ...preset([{ package: '@acme/brand-a' }, { package: '@acme/brand-b' }], [['@acme/brand-a', '@acme/brand-b']]),
    };
    expect(() => resolveIn(files, { HYDRAOS_BASE_PRESET: '@acme/preset' })).toThrow(
      'The pair form [["a", "b"]] is gone',
    );
  });

  it('returns an absolute, existing iconsDir when icons is set', () => {
    const files = { ...brandPackage(BRAND, 'acme-brand', { icons: './icons' }), ...listed };
    const iconsDir = resolveIn(files).brand?.iconsDir ?? '';
    expect(isAbsolute(iconsDir) && existsSync(join(iconsDir, 'favicon.ico'))).toBe(true);
  });

  it.each<[string, Files, string]>([
    [
      'two brands are enabled',
      {
        ...brandPackage('@acme/brand-b', 'brand-b'),
        ...brandPackage('@acme/brand-a', 'brand-a'),
        ...operatorFile([{ package: '@acme/brand-b' }, { package: '@acme/brand-a' }]),
      },
      'brand is provided by both @acme/brand-a and @acme/brand-b; disable one of them',
    ],
    [
      'a brand uses when-configured',
      { ...brandPackage(BRAND, 'acme-brand', { enable: 'when-configured' }), ...listed },
      'Invalid hydraos key in @acme/brand:\n  • enable: a brand plugin cannot use enable "when-configured"; use true or false',
    ],
    [
      'the entry does not resolve',
      { ...brandPackage(BRAND, 'acme-brand', { entry: './missing' }), ...listed },
      '@acme/brand: brand entry ./missing does not resolve',
    ],
    [
      'the icons folder does not exist',
      { ...brandPackage(BRAND, 'acme-brand', { icons: './nope' }), ...listed },
      '@acme/brand: brand icons ./nope is not a folder',
    ],
  ])('throws when %s', (_case, files, message) => {
    expect(() => resolveIn(files)).toThrow(message);
  });

  describe('with an operator root', () => {
    function root(): string {
      return tempDir({
        'package.json': JSON.stringify({ name: 'root', private: true, dependencies: { '@acme/brand-root': '1.0.0' } }),
        ...brandPackage('@acme/brand-root', 'brand-root', { icons: './icons' }),
      });
    }

    it('resolves a brand installed there through the root', () => {
      const dir = root();
      const { brand } = resolveIn({}, { HYDRAOS_PLUGIN_ROOT: dir });
      expect(brand).toEqual({
        packageName: '@acme/brand-root',
        name: 'Acme',
        packageDir: join(dir, 'node_modules', '@acme/brand-root'),
        entryPath: join(dir, 'node_modules', '@acme/brand-root', 'brand.js'),
        iconsDir: join(dir, 'node_modules', '@acme/brand-root', 'icons'),
      });
    });

    it('fails when the workspace also enables a brand', () => {
      const files = { ...brandPackage('@acme/brand-ws', 'brand-ws'), ...operatorFile([{ package: '@acme/brand-ws' }]) };
      expect(() => resolveIn(files, { HYDRAOS_PLUGIN_ROOT: root() })).toThrow(
        'brand is provided by both @acme/brand-root and @acme/brand-ws; disable one of them',
      );
    });
  });

  it('loads no Nest code and returns null on this checkout', () => {
    const src = dirname(fileURLToPath(import.meta.url));
    const script = `
      import { registerHooks } from 'node:module';
      registerHooks({
        resolve(specifier, context, next) {
          const fromSrc = context.parentURL?.startsWith(${JSON.stringify(pathToFileURL(src).href)}) === true;
          if (specifier.startsWith('@nestjs/') || (fromSrc && specifier === './index.js')) {
            throw new Error('loaded ' + specifier);
          }
          return next(specifier, context);
        },
      });
      const { resolveBrand } = await import(${JSON.stringify(join(src, 'brand.ts'))});
      process.stdout.write(String(resolveBrand({ env: ${JSON.stringify(NO_ROOT)} })));
    `;
    const hook = join(src, '..', 'scripts', 'ts-source-hook.mjs');
    const out = execFileSync(process.execPath, ['--import', hook, '--input-type=module', '-e', script], {
      cwd: tmpdir(),
      stdio: ['ignore', 'pipe', 'ignore'],
    }).toString();
    expect(out).toBe('null');
  });
});
