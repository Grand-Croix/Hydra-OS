import { readdirSync } from 'fs';
import { join } from 'path';

export const migrationsDir = join(__dirname, '..', '..', 'database', 'migrations');

export const migrationVersions = (): string[] =>
  readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .map((file) => file.slice(0, file.indexOf('_')))
    .sort();
