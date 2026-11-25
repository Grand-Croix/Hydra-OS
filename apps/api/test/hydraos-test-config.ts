import { createRequire } from 'node:module';
import { join } from 'node:path';

const API_ROOT = process.cwd();

// resolve from plugins-config, the package that lists managed-edition as an optional dependency
const fromPluginsConfig = createRequire(
  createRequire(join(API_ROOT, 'package.json')).resolve('@hydrahost/plugins-config'),
);

export function managedEditionInstalled(): boolean {
  try {
    fromPluginsConfig.resolve('@hydrahost/managed-edition/package.json');
    return true;
  } catch {
    return false;
  }
}

export function testOperatorFile(): string {
  return join(API_ROOT, 'test', 'hydraos', managedEditionInstalled() ? 'managed.json' : 'boss.json');
}
