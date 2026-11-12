import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// the generator loads this .ts source before tsc, so it imports nothing relative at runtime.

export interface OperatorRoot {
  dir: string;
  requireFn: NodeJS.Require;
  packageJson: unknown;
}

export function pluginRootDir(env: NodeJS.ProcessEnv, workspaceRoot: string | undefined): string | undefined {
  const override = env.HYDRAOS_PLUGIN_ROOT?.trim() ?? '';
  if (override !== '') return resolve(override);
  return workspaceRoot === undefined ? undefined : join(workspaceRoot, 'plugins');
}

// the images set HYDRAOS_PLUGIN_ROOT whether or not they hold a root, so a missing root is not an error.
export function readOperatorRoot(dir: string | undefined): OperatorRoot | undefined {
  if (dir === undefined || !existsSync(join(dir, 'package.json'))) return undefined;
  const real = realpathSync(dir);
  const packageJson: unknown = JSON.parse(readFileSync(join(real, 'package.json'), 'utf8'));
  return { dir: real, requireFn: createRequire(join(real, 'package.json')), packageJson };
}

export function strayCopies(dir: string, names: readonly string[], scopes: readonly string[]): string[] {
  const nodeModules = join(dir, 'node_modules');
  const installed = new Set([...topLevelPackages(nodeModules), ...storePackages(join(nodeModules, '.pnpm'))]);
  return [...installed].filter((name) => names.includes(name) || scopes.some((scope) => name.startsWith(scope))).sort();
}

const hooked = new Set<string>();

// the require conditions also for an ESM importer: the hub is CommonJS, and zod's import build defines other classes.
export function installSharedPackageHook(dir: string, hubRequire: NodeJS.Require, names: readonly string[]): void {
  if (hooked.has(dir)) return;
  hooked.add(dir);
  const under = `${pathToFileURL(dir).href}/`;
  const shared = new Set(names);
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL?.startsWith(under) !== true || !shared.has(packageName(specifier))) {
        return nextResolve(specifier, context);
      }
      const hub = resolvedPath(hubRequire, specifier);
      return hub === undefined ? nextResolve(specifier, context) : { url: pathToFileURL(hub).href, shortCircuit: true };
    },
  });
}

// require.resolve runs the resolve hooks, so a root importer that reaches another file means the hook is not active.
export function assertHubCopies(root: OperatorRoot, hubRequire: NodeJS.Require, names: readonly string[]): void {
  for (const name of names) {
    const hub = resolvedPath(hubRequire, name);
    if (hub === undefined) continue;
    const seen = resolvedPath(root.requireFn, name);
    if (seen !== hub) {
      throw new Error(
        `operator root ${root.dir}: ${name} resolves to ${seen ?? 'nothing'}, not to the hub's copy ${hub}`,
      );
    }
  }
}

export function openOperatorRoot(
  dir: string | undefined,
  hubRequire: NodeJS.Require,
  shared: { names: readonly string[]; scopes: readonly string[] },
): OperatorRoot | undefined {
  const root = readOperatorRoot(dir);
  if (root === undefined) return undefined;
  const strays = strayCopies(root.dir, shared.names, shared.scopes);
  if (strays.length > 0) throw new Error(strayCopiesMessage(root.dir, strays));
  installSharedPackageHook(root.dir, hubRequire, shared.names);
  return root;
}

function strayCopiesMessage(dir: string, strays: readonly string[]): string {
  return [
    `operator root ${dir} installs ${strays.join(', ')}.`,
    'The hub shares one copy of these packages with every plugin; a second copy breaks instanceof checks and patches the hub twice.',
    `Run pnpm plugins:root init --dir ${dir}, then pnpm --dir ${dir} install.`,
    'A plugin that needs a @nestjs/ or @ts-rest/ package the hub does not ship cannot run from the operator root.',
  ].join(' ');
}

function packageName(specifier: string): string {
  const [first = specifier, second] = specifier.split('/');
  return first.startsWith('@') && second !== undefined ? `${first}/${second}` : first;
}

function topLevelPackages(nodeModules: string): string[] {
  if (!existsSync(nodeModules)) return [];
  return readdirSync(nodeModules).flatMap((entry) => {
    if (entry.startsWith('.')) return [];
    if (!entry.startsWith('@')) return [entry];
    return readdirSync(join(nodeModules, entry)).map((child) => `${entry}/${child}`);
  });
}

// pnpm names a store entry <name with "/" as "+">@<version>, with any peer suffixes after the version.
function storePackages(store: string): string[] {
  if (!existsSync(store)) return [];
  return readdirSync(store).flatMap((entry) => {
    const at = entry.indexOf('@', 1);
    return at === -1 ? [] : [entry.slice(0, at).replace('+', '/')];
  });
}

const UNRESOLVABLE = new Set(['MODULE_NOT_FOUND', 'ERR_PACKAGE_PATH_NOT_EXPORTED']);

// the hub image ships no browser packages, and a package without a require export has no CommonJS copy to share.
function resolvedPath(requireFn: NodeJS.Require, name: string): string | undefined {
  try {
    return requireFn.resolve(name);
  } catch (err) {
    if (err instanceof Error && 'code' in err && typeof err.code === 'string' && UNRESOLVABLE.has(err.code)) {
      return undefined;
    }
    throw err;
  }
}
