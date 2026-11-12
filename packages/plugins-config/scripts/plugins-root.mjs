#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { findUp } from '../src/hydraos-config.ts';
import { pluginRootDir } from '../src/operator-root.ts';
import { rootPackageJson, rootWorkspaceYaml } from '../src/root-init.ts';
import { SHARED_PACKAGES } from '../src/shared.ts';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const USAGE = 'usage: pnpm plugins:root init [--dir <path>]';

function targetDir(args) {
  const flag = args.indexOf('--dir');
  if (flag === -1) return pluginRootDir(process.env, findUp(pkgRoot, 'pnpm-workspace.yaml'));
  const value = args[flag + 1];
  return value === undefined ? undefined : resolve(value);
}

function run(argv) {
  const [command, ...args] = argv;
  const dir = command === 'init' ? targetDir(args) : undefined;
  if (dir === undefined) throw new Error(USAGE);
  mkdirSync(dir, { recursive: true });
  const packageJson = join(dir, 'package.json');
  if (!existsSync(packageJson)) writeFileSync(packageJson, rootPackageJson());
  const workspaceYaml = join(dir, 'pnpm-workspace.yaml');
  const existing = existsSync(workspaceYaml) ? readFileSync(workspaceYaml, 'utf8') : undefined;
  writeFileSync(workspaceYaml, rootWorkspaceYaml(existing, SHARED_PACKAGES));
  console.log(`plugins:root: the operator root ${dir} is ready`);
  console.log(`plugins:root: add a plugin with pnpm --dir ${dir} add --save-exact <package>@<version>`);
}

try {
  run(process.argv.slice(2));
} catch (err) {
  console.error(`plugins:root: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}
