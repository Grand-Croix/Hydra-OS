import { existsSync, readdirSync, readFileSync } from 'fs';
import { dirname, join, relative, resolve } from 'path';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { rediscloudZoneAclManifest } from '../../plugin';

const packageRoot = resolve(__dirname, '..', '..');

const PackageJsonSchema = z.object({
  main: z.string(),
  exports: z.object({ '.': z.object({ require: z.string() }) }),
});

const packageJson = PackageJsonSchema.parse(JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8')));

const migrationsDirFrom = (entry: string): string => {
  const offset = relative(packageRoot, z.string().parse(rediscloudZoneAclManifest.migrationsDir));
  return resolve(dirname(resolve(packageRoot, entry)), offset);
};

describe('rediscloudZoneAclManifest.migrationsDir', () => {
  it.each([
    ['require export', packageJson.exports['.'].require],
    ['main', packageJson.main],
  ])('resolves from the %s entry to the package migrations', (_name, entry) => {
    const migrationsDir = migrationsDirFrom(entry);

    expect(migrationsDir).toBe(join(packageRoot, 'database', 'migrations'));
    expect(existsSync(migrationsDir)).toBe(true);
    expect(readdirSync(migrationsDir)).toEqual(
      expect.arrayContaining(['0001_create_zone_acl_ledger.sql', '0002_pending_state.sql']),
    );
  });
});
