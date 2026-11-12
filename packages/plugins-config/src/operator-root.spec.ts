import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { openOperatorRoot, pluginRootDir, readOperatorRoot, strayCopies } from './operator-root.js';
import { SHARED_PACKAGES, SHARED_SCOPES } from './shared.js';

const srcDir = dirname(fileURLToPath(import.meta.url));
const shared = { names: SHARED_PACKAGES, scopes: SHARED_SCOPES };
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tree(files: Record<string, string>): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'hydraos-root-')));
  dirs.push(dir);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

const ROOT_PACKAGE_JSON = JSON.stringify({
  name: 'operator-root',
  private: true,
  dependencies: { '@fixture/plugin-root-cjs': '1.0.0', '@fixture/plugin-root-esm': '1.0.0' },
});

const CJS_PLUGIN = [
  "const sdk = require('@hydrahost/plugin-sdk');",
  "const { z } = require('zod');",
  "const { Injectable } = require('@nestjs/common');",
  "const React = require('react');",
  'module.exports = { sdk, Injectable, React, schema: z.object({}) };',
  '',
].join('\n');

const ESM_PLUGIN = [
  "import * as sdk from '@hydrahost/plugin-sdk';",
  "import { z } from 'zod';",
  "import { Injectable } from '@nestjs/common';",
  "import React from 'react';",
  'export { sdk, Injectable, React };',
  'export const schema = z.object({});',
  '',
].join('\n');

const HARNESS = [
  "import { createRequire } from 'node:module';",
  "import { join } from 'node:path';",
  "import { pathToFileURL } from 'node:url';",
  'const [srcDir, rootDir, outsideDir, mode] = process.argv.slice(2);',
  "const { assertHubCopies, openOperatorRoot } = await import(pathToFileURL(join(srcDir, 'operator-root.ts')).href);",
  "const { SHARED_PACKAGES, SHARED_SCOPES } = await import(pathToFileURL(join(srcDir, 'shared.ts')).href);",
  "const hub = createRequire(join(srcDir, '..', 'package.json'));",
  "if (mode === 'hook') {",
  '  const root = openOperatorRoot(rootDir, hub, { names: SHARED_PACKAGES, scopes: SHARED_SCOPES });',
  '  assertHubCopies(root, hub, SHARED_PACKAGES);',
  '}',
  'const same = (m) => ({',
  "  sdk: m.sdk.definePlugin === hub('@hydrahost/plugin-sdk').definePlugin,",
  "  sdkClass: Object.create(m.sdk.LifecycleGateRejection.prototype) instanceof hub('@hydrahost/plugin-sdk').LifecycleGateRejection,",
  "  zod: m.schema instanceof hub('zod').ZodType,",
  "  nest: m.Injectable === hub('@nestjs/common').Injectable,",
  "  react: m.React === hub('react'),",
  '});',
  'const result = {};',
  "try { result.cjs = same(createRequire(join(rootDir, 'package.json'))('@fixture/plugin-root-cjs')); } catch (err) { result.cjs = err.code; }",
  "try { result.esm = same(await import(pathToFileURL(join(rootDir, 'node_modules/@fixture/plugin-root-esm/index.js')).href)); } catch (err) { result.esm = err.code; }",
  "result.outside = createRequire(join(outsideDir, 'index.js')).resolve('zod');",
  'process.stdout.write(JSON.stringify(result));',
  '',
].join('\n');

const harnessResult = z.object({
  cjs: z.union([z.string(), z.record(z.boolean())]),
  esm: z.union([z.string(), z.record(z.boolean())]),
  outside: z.string(),
});

function runHarness(mode: 'hook' | 'none') {
  const root = tree({
    'package.json': ROOT_PACKAGE_JSON,
    'node_modules/@fixture/plugin-root-cjs/package.json': JSON.stringify({
      name: '@fixture/plugin-root-cjs',
      version: '1.0.0',
      main: 'index.js',
    }),
    'node_modules/@fixture/plugin-root-cjs/index.js': CJS_PLUGIN,
    'node_modules/@fixture/plugin-root-esm/package.json': JSON.stringify({
      name: '@fixture/plugin-root-esm',
      version: '1.0.0',
      type: 'module',
      exports: './index.js',
    }),
    'node_modules/@fixture/plugin-root-esm/index.js': ESM_PLUGIN,
  });
  const outside = tree({
    'index.js': '',
    'node_modules/zod/package.json': JSON.stringify({ name: 'zod', version: '0.0.0', main: 'index.js' }),
    'node_modules/zod/index.js': '',
  });
  const harness = join(tree({ 'harness.mjs': HARNESS }), 'harness.mjs');
  const out = execFileSync(process.execPath, [harness, srcDir, root, outside, mode], { encoding: 'utf8' });
  return { result: harnessResult.parse(JSON.parse(out)), outside };
}

describe('pluginRootDir', () => {
  it('takes HYDRAOS_PLUGIN_ROOT over the workspace default', () => {
    expect(pluginRootDir({ HYDRAOS_PLUGIN_ROOT: '/srv/plugins' }, '/repo')).toBe('/srv/plugins');
  });

  it('defaults to the plugins directory of the workspace', () => {
    expect(pluginRootDir({}, '/repo')).toBe('/repo/plugins');
  });

  it('has no root without the variable and outside a workspace', () => {
    expect(pluginRootDir({ HYDRAOS_PLUGIN_ROOT: '  ' }, undefined)).toBeUndefined();
  });
});

describe('readOperatorRoot', () => {
  it('reads no root from a missing directory or a directory without a package.json', () => {
    const dir = tree({ 'README.md': '' });
    expect(readOperatorRoot(join(dir, 'absent'))).toBeUndefined();
    expect(readOperatorRoot(dir)).toBeUndefined();
  });

  it('reads the real path and the package.json of a root', () => {
    const dir = tree({ 'package.json': ROOT_PACKAGE_JSON });
    const link = `${dir}-link`;
    symlinkSync(dir, link);
    dirs.push(link);
    const root = readOperatorRoot(link);
    expect(root?.dir).toBe(dir);
    expect(root?.packageJson).toEqual(JSON.parse(ROOT_PACKAGE_JSON));
  });
});

describe('strayCopies', () => {
  it('finds shared packages in a pnpm store by name and by scope', () => {
    const dir = tree({
      'node_modules/.pnpm/lock.yaml': '',
      'node_modules/.pnpm/zod@3.25.76/node_modules/zod/package.json': '{}',
      'node_modules/.pnpm/@nestjs+graphql@13.1.0_@nestjs+common@11.2.8/node_modules/@nestjs/graphql/package.json': '{}',
      'node_modules/.pnpm/@fixture+plugin-root-cjs@file+plugin-root-cjs_react@19.3.1/node_modules/@fixture/plugin-root-cjs/package.json':
        '{}',
    });
    expect(strayCopies(dir, SHARED_PACKAGES, SHARED_SCOPES)).toEqual(['@nestjs/graphql', 'zod']);
  });

  it('finds shared packages at the top of a hoisted install', () => {
    const dir = tree({
      'node_modules/react/package.json': '{}',
      'node_modules/@ts-rest/core/package.json': '{}',
      'node_modules/@fixture/plugin-root-cjs/package.json': '{}',
    });
    expect(strayCopies(dir, SHARED_PACKAGES, SHARED_SCOPES)).toEqual(['@ts-rest/core', 'react']);
  });

  it('finds none in a root that installs only its plugins', () => {
    const dir = tree({
      'node_modules/.pnpm/lock.yaml': '',
      'node_modules/.pnpm/@fixture+plugin-root-esm@file+plugin-root-esm/node_modules/@fixture/plugin-root-esm/package.json':
        '{}',
    });
    expect(strayCopies(dir, SHARED_PACKAGES, SHARED_SCOPES)).toEqual([]);
  });
});

describe('openOperatorRoot', () => {
  it('refuses a root that installs a shared package and names it', () => {
    const dir = tree({
      'package.json': ROOT_PACKAGE_JSON,
      'node_modules/.pnpm/zod@3.25.76/node_modules/zod/package.json': '{}',
    });
    expect(() => openOperatorRoot(dir, createRequire(import.meta.url), shared)).toThrow(
      `operator root ${dir} installs zod`,
    );
  });

  it('opens no root from a directory without a package.json', () => {
    expect(openOperatorRoot(tree({ 'README.md': '' }), createRequire(import.meta.url), shared)).toBeUndefined();
  });
});

const UNRESOLVABLE_HARNESS = [
  "import { createRequire } from 'node:module';",
  "import { join } from 'node:path';",
  "import { pathToFileURL } from 'node:url';",
  'const [srcDir, rootDir] = process.argv.slice(2);',
  "const { installSharedPackageHook } = await import(pathToFileURL(join(srcDir, 'operator-root.ts')).href);",
  "installSharedPackageHook(rootDir, createRequire(join(srcDir, '..', 'package.json')), ['hydraos-root-only']);",
  'let result;',
  "try { result = createRequire(join(rootDir, 'package.json'))('hydraos-root-only'); } catch (err) { result = err.code; }",
  'process.stdout.write(JSON.stringify(result));',
  '',
].join('\n');

describe('the shared-package hook', () => {
  const allTrue = { sdk: true, sdkClass: true, zod: true, nest: true, react: true };

  it('gives a CommonJS and an ESM root plugin the hub SDK, zod, Nest and React', () => {
    const { result } = runHarness('hook');
    expect(result.cjs).toEqual(allTrue);
    expect(result.esm).toEqual(allTrue);
  });

  it('leaves an importer outside the root on its own copy', () => {
    const { result, outside } = runHarness('hook');
    expect(result.outside).toBe(join(outside, 'node_modules/zod/index.js'));
  });

  it("falls back to the importer's own resolution for a shared name the hub cannot resolve", () => {
    const root = tree({
      'package.json': ROOT_PACKAGE_JSON,
      'node_modules/hydraos-root-only/package.json': JSON.stringify({ name: 'hydraos-root-only', main: 'index.js' }),
      'node_modules/hydraos-root-only/index.js': "module.exports = 'root copy';",
    });
    const harness = join(tree({ 'harness.mjs': UNRESOLVABLE_HARNESS }), 'harness.mjs');
    expect(JSON.parse(execFileSync(process.execPath, [harness, srcDir, root], { encoding: 'utf8' }))).toBe('root copy');
  });

  it('resolves no shared package for a root plugin without the hook', () => {
    const { result } = runHarness('none');
    expect(result.cjs).toBe('MODULE_NOT_FOUND');
    expect(result.esm).toBe('ERR_MODULE_NOT_FOUND');
  });
});
