#!/usr/bin/env node
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import './ts-source-hook.mjs';

// static imports resolve before the hook module runs, so the src modules load after it.

const { pluginCandidates } = await import('../src/candidates.ts');
const { discoverPackages, readPackageKeys } = await import('../src/discover.ts');
const {
  configTypePackages,
  configTypesFile,
  frontendBarrel,
  frontendPackages,
  hydraosConfigJsonSchema,
  pluginSourcesCss,
  rootFrontendShim,
  rootShimSpecifier,
} = await import('../src/generate.ts');
const { hydraosConfigSchema, hydraosPluginEntrySchema } = await import('../src/hydraos-config.ts');

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
// --schema loads every candidate's manifest, so only the build passes it, after the plugins are built.
const emitSchema = process.argv.includes('--schema');

function run() {
  const { candidates } = pluginCandidates({
    env: process.env,
    cwd: process.cwd(),
    requireFn: createRequire(import.meta.url),
    logger: { warn: (message) => console.warn(`generate-optional-frontend: ${message}`) },
  });
  const { root } = candidates;
  if (root !== undefined) console.log(`generate-optional-frontend: operator root ${root.dir}`);
  const keys = readPackageKeys(candidates);

  let rootShim;
  if (root !== undefined) {
    const shim = rootFrontendShim(keys);
    const shimDir = join(root.dir, '.hydraos');
    mkdirSync(shimDir, { recursive: true });
    writeFileSync(join(shimDir, 'frontends.generated.mjs'), shim.module);
    writeFileSync(join(shimDir, 'frontends.generated.d.mts'), shim.declarations);
    rootShim = rootShimSpecifier(pkgRoot, join(shimDir, 'frontends.generated.mjs'));
  }
  writeFileSync(join(pkgRoot, 'src', 'optional-frontend.generated.ts'), frontendBarrel(keys, rootShim));
  writeFileSync(
    join(pkgRoot, 'src', 'plugin-sources.generated.css'),
    pluginSourcesCss(keys, realpathSync(join(pkgRoot, 'src'))),
  );
  writeFileSync(join(pkgRoot, 'src', 'config-env.generated.d.ts'), configTypesFile(keys));
  const frontends = frontendPackages(keys).map((key) => key.name);
  console.log(`generate-optional-frontend: ${frontends.length} frontend plugin(s) [${frontends.join(', ') || 'none'}]`);
  console.log(`generate-optional-frontend: ${configTypePackages(keys).length} typed plugin config(s)`);

  if (!emitSchema) return;
  const packages = discoverPackages(candidates);
  const schema = hydraosConfigJsonSchema({ file: hydraosConfigSchema, entry: hydraosPluginEntrySchema, packages });
  mkdirSync(join(pkgRoot, 'dist'), { recursive: true });
  writeFileSync(join(pkgRoot, 'dist', 'hydraos.config.schema.json'), `${JSON.stringify(schema, null, 2)}\n`);
  console.log(`generate-optional-frontend: dist/hydraos.config.schema.json for ${packages.length} package(s)`);
}

try {
  run();
} catch (err) {
  console.error(`generate-optional-frontend: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}
