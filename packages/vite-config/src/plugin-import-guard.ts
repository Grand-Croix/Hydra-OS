import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

type ReadText = (path: string) => string | undefined;

function readText(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
}

// why a browser bundle must not hold this import, or undefined when the import is safe there.
export function serverOnlyImportReason(source: string): string | undefined {
  if (source.startsWith('node:')) return 'a Node built-in does not run in the browser';
  if (source === '@repo/database') return 'the Prisma client is server-only; import @repo/database/enums for enums';
  if (source.startsWith('@repo/database/') && source !== '@repo/database/enums') {
    return 'only @repo/database/enums is safe in the browser; the other database subpaths are server-only';
  }
  return undefined;
}

function namesFrontend(packageJson: string): boolean {
  const pkg: unknown = JSON.parse(packageJson);
  if (typeof pkg !== 'object' || pkg === null || !('hydraos' in pkg)) return false;
  const { hydraos } = pkg;
  return typeof hydraos === 'object' && hydraos !== null && 'frontend' in hydraos;
}

// the nearest package.json owns a module; it is plugin frontend code when that file's hydraos key names a frontend.
export function pluginPackageLookup(read: ReadText = readText): (moduleId: string) => string | undefined {
  const byDir = new Map<string, string | undefined>();
  const lookup = (dir: string): string | undefined => {
    if (byDir.has(dir)) return byDir.get(dir);
    const packageJson = read(join(dir, 'package.json'));
    let found: string | undefined;
    if (packageJson !== undefined) found = namesFrontend(packageJson) ? dir : undefined;
    else if (dirname(dir) !== dir) found = lookup(dirname(dir));
    byDir.set(dir, found);
    return found;
  };
  // rollup's commonjs wrappers prefix the file path with \0 and add a query.
  return (moduleId) => {
    const real = moduleId.startsWith('\0') ? moduleId.slice(1) : moduleId;
    return lookup(dirname(real.split('?')[0] ?? real));
  };
}
