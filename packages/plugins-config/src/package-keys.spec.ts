import { readHydraosPackageMeta, type HydraosPackageMeta } from '@hydrahost/plugin-sdk';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import type { PackageKey } from './discover.js';
import { frontendPackages } from './generate.js';

const require = createRequire(import.meta.url);

const SDK = '@hydrahost/plugin-sdk';

const RECOMMENDED_PRESET = '@hydrahost/preset-recommended';

const SIDEBAR_ORDER = [
  'helpdesk-pylon',
  'analytics',
  'webvm-terminal',
  'operator-hub',
  'hubspot-leads',
  'salesforce-leads',
  'lender-device-associations',
  'commerce',
  'bid-ask',
  'device-monitoring',
  'netbird-zone-access',
];

const ownPackageJson = z
  .object({
    dependencies: z.record(z.string()).default({}),
    optionalDependencies: z.record(z.string()).default({}),
  })
  .parse(require('../package.json'));

const errorCode = z.object({ code: z.string() });

function isInstalled(name: string): boolean {
  try {
    require.resolve(`${name}/package.json`);
  } catch (error) {
    const parsed = errorCode.safeParse(error);
    return !(parsed.success && parsed.data.code === 'MODULE_NOT_FOUND');
  }
  return true;
}

const installed = [...Object.keys(ownPackageJson.dependencies), ...Object.keys(ownPackageJson.optionalDependencies)]
  .filter((name) => name.startsWith('@hydrahost/'))
  .filter(isInstalled);

const pluginPackages = installed.filter((name) => name !== SDK && name !== RECOMMENDED_PRESET);

function packageJsonOf(name: string): unknown {
  return require(`${name}/package.json`);
}

function metaOf(name: string): HydraosPackageMeta | undefined {
  return readHydraosPackageMeta(packageJsonOf(name), name);
}

const pluginsDir = fileURLToPath(new URL('../../plugins/', import.meta.url));

function pluginDirectories(): string[] {
  return readdirSync(pluginsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

const pluginPackageJson = z.object({
  name: z.string(),
  files: z.array(z.string()).default([]),
  exports: z.record(z.unknown()).default({}),
});

const typesExport = z.object({ types: z.string() });
const esmOnlyExport = z.object({ import: z.string().startsWith('./dist/esm/'), require: z.undefined() });

function parseSource(file: string): ts.SourceFile {
  return ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
}

function propertyName(name: ts.PropertyName): string {
  return ts.isStringLiteral(name) || ts.isIdentifier(name) ? name.text : name.getText();
}

function declaresConfigSchema(manifestFile: string): boolean {
  let declared = false;
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'definePlugin') {
      const [manifest] = node.arguments;
      if (manifest !== undefined && ts.isObjectLiteralExpression(manifest)) {
        declared ||= manifest.properties.some(
          (property) => ts.isPropertyAssignment(property) && propertyName(property.name) === 'configSchema',
        );
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(parseSource(manifestFile));
  return declared;
}

function pluginSettingsKeys(configTypesFile: string): string[] {
  if (!existsSync(configTypesFile)) return [];
  const keys: string[] = [];
  for (const statement of parseSource(configTypesFile).statements) {
    if (!ts.isModuleDeclaration(statement) || statement.name.text !== SDK) continue;
    if (statement.body === undefined || !ts.isModuleBlock(statement.body)) continue;
    for (const declaration of statement.body.statements) {
      if (!ts.isInterfaceDeclaration(declaration) || declaration.name.text !== 'PluginSettings') continue;
      for (const member of declaration.members) {
        if (ts.isPropertySignature(member)) keys.push(propertyName(member.name));
      }
    }
  }
  return keys;
}

const CONTRACT_FIELDS: readonly ('defines' | 'provides' | 'requires' | 'optional')[] = [
  'defines',
  'provides',
  'requires',
  'optional',
];

const manifestModule = z.object({
  pluginManifest: z
    .object({
      id: z.string(),
      version: z.string(),
      operatorOnly: z.boolean().optional(),
      defines: z.array(z.unknown()).optional(),
      provides: z.array(z.unknown()).optional(),
      requires: z.array(z.unknown()).optional(),
      optional: z.array(z.unknown()).optional(),
    })
    .strict(),
});

const manifestPackageJson = z.object({ version: z.string(), files: z.array(z.string()).default([]) });

const MANIFEST_FIELDS = ['id', 'version', 'operatorOnly'];

interface ManifestHalf {
  file: string;
  callee: string;
}

const MANIFEST_HALVES: readonly ManifestHalf[] = [
  { file: 'plugin.ts', callee: 'definePlugin' },
  { file: 'plugin-frontend.ts', callee: 'defineFrontendPlugin' },
];

function defineArgument(source: ts.SourceFile, callee: string): ts.ObjectLiteralExpression | undefined {
  const found: ts.ObjectLiteralExpression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === callee) {
      const [manifest] = node.arguments;
      if (manifest !== undefined && ts.isObjectLiteralExpression(manifest)) found.push(manifest);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found[0];
}

function manifestUse(
  file: string,
  callee: string,
): { spreads: string[]; ownFields: string[]; importsManifest: boolean } {
  const source = parseSource(file);
  const properties: readonly ts.ObjectLiteralElementLike[] = defineArgument(source, callee)?.properties ?? [];
  return {
    spreads: properties.flatMap((property) =>
      ts.isSpreadAssignment(property) ? [property.expression.getText(source)] : [],
    ),
    ownFields: properties.flatMap((property) =>
      (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) &&
      MANIFEST_FIELDS.includes(propertyName(property.name))
        ? [propertyName(property.name)]
        : [],
    ),
    importsManifest: source.statements.some(
      (statement) =>
        ts.isImportDeclaration(statement) &&
        ts.isStringLiteral(statement.moduleSpecifier) &&
        statement.moduleSpecifier.text === './manifest',
    ),
  };
}

describe('hydraos package keys', () => {
  it('exports package.json from every installed hydrahost dependency', () => {
    expect(installed).toContain(SDK);
    for (const name of installed) {
      expect(() => packageJsonOf(name), name).not.toThrow();
    }
  });

  it('gives every installed plugin dependency and managed-edition a hydraos key', () => {
    expect(pluginPackages.length).toBeGreaterThan(0);
    for (const name of pluginPackages) {
      expect(metaOf(name)?.id, name).toBe(name.replace(/^@hydrahost\/(plugin-)?/, ''));
    }
  });

  it('gives the SDK and the recommended preset no hydraos key', () => {
    expect(installed).toContain(RECOMMENDED_PRESET);
    expect(metaOf(SDK)).toBeUndefined();
    expect(metaOf(RECOMMENDED_PRESET)).toBeUndefined();
  });

  it("ranks the frontends in today's sidebar order", () => {
    const keys = pluginPackages.flatMap((name): PackageKey[] => {
      const meta = metaOf(name);
      return meta === undefined
        ? []
        : [{ name, meta, packageJson: require.resolve(`${name}/package.json`), installedIn: 'plugins-config' }];
    });
    const installedIds = keys.map((key) => key.meta.id);
    const ordered = frontendPackages(keys).map((key) => key.meta.id);

    expect(ordered.filter((id) => SIDEBAR_ORDER.includes(id))).toEqual(
      SIDEBAR_ORDER.filter((id) => installedIds.includes(id)),
    );
  });

  it('uses each id once', () => {
    const ids = pluginPackages.map((name) => metaOf(name)?.id);

    expect(new Set(ids).size).toBe(ids.length);
  });

  it('gives every plugin directory a hydraos key whose id is the directory name', () => {
    const dirs = pluginDirectories();

    expect(dirs.length).toBeGreaterThan(0);
    for (const dir of dirs) {
      const pkgJson: unknown = JSON.parse(readFileSync(join(pluginsDir, dir, 'package.json'), 'utf8'));
      expect(readHydraosPackageMeta(pkgJson, dir)?.id, dir).toBe(dir);
    }
  });

  it('ships every plugin frontend manifest as ESM only', () => {
    const frontends: string[] = [];
    const notEsm: string[] = [];
    for (const dir of pluginDirectories()) {
      const pkgJson: unknown = JSON.parse(readFileSync(join(pluginsDir, dir, 'package.json'), 'utf8'));
      const entry = readHydraosPackageMeta(pkgJson, dir)?.frontend?.entry;
      if (entry === undefined) continue;
      frontends.push(dir);
      if (!esmOnlyExport.safeParse(pluginPackageJson.parse(pkgJson).exports[entry]).success) notEsm.push(dir);
    }

    expect(frontends).toContain('hello-world');
    expect(notEsm.sort()).toEqual([]);
  });

  it('types the settings of exactly the plugins whose manifest declares a config schema', () => {
    const typed: string[] = [];
    for (const dir of pluginDirectories()) {
      const pkg = pluginPackageJson.parse(JSON.parse(readFileSync(join(pluginsDir, dir, 'package.json'), 'utf8')));
      const manifestFile = join(pluginsDir, dir, typesExport.parse(pkg.exports['.']).types);
      const hasConfigSchema = declaresConfigSchema(manifestFile);
      if (hasConfigSchema) typed.push(dir);

      expect(
        {
          configExport: pkg.exports['./config'],
          shipsConfigTypes: pkg.files.includes('config.d.ts'),
          settingsKeys: pluginSettingsKeys(join(pluginsDir, dir, 'config.d.ts')),
        },
        dir,
      ).toEqual({
        configExport: hasConfigSchema ? { types: './config.d.ts' } : undefined,
        shipsConfigTypes: hasConfigSchema,
        settingsKeys: hasConfigSchema ? [pkg.name] : [],
      });
    }

    expect(typed).toContain('nomad');
  });
});

describe('plugin manifests', () => {
  it.each(pluginDirectories())('%s takes its id, version and operatorOnly from manifest.ts', async (dir) => {
    const root = join(pluginsDir, dir);
    const pkgJson: unknown = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    const pkg = manifestPackageJson.parse(pkgJson);
    const loaded: unknown = await import(join(root, 'manifest.ts'));
    const { pluginManifest } = manifestModule.parse(loaded);

    expect(pluginManifest.id).toBe(readHydraosPackageMeta(pkgJson, dir)?.id);
    expect(pluginManifest.version).toBe(pkg.version);
    expect(pkg.files).toContain('manifest.ts');
    expect(
      readHydraosPackageMeta(pkgJson, dir)?.backend !== undefined ||
        CONTRACT_FIELDS.every((field) => pluginManifest[field] === undefined),
      `${dir} sets a contract field in manifest.ts, but its hydraos key has no backend, so the hub never reads it`,
    ).toBe(true);
    for (const half of MANIFEST_HALVES.filter(({ file }) => existsSync(join(root, file)))) {
      expect(manifestUse(join(root, half.file), half.callee), `${dir}/${half.file}`).toEqual({
        spreads: ['pluginManifest'],
        ownFields: [],
        importsManifest: true,
      });
    }
  });
});
