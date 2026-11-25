// Proves each HYDRAOS_BOOTSTRAP_SSO_* variable that the operator seed reads has a row in docs/sso.md and both entries of secretspec.toml.
// Setup: reads the seed source, the docs page and the secret contract as text.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(__dirname, '../../../../../..');
const seedSource = readFileSync(resolve(__dirname, '../operator-sso-seed.ts'), 'utf8');
const docs = readFileSync(resolve(repoRoot, 'docs/sso.md'), 'utf8').split('\n');
const secretspec = readFileSync(resolve(repoRoot, 'secretspec.toml'), 'utf8').split('\n');

const names = [...new Set(seedSource.match(/HYDRAOS_BOOTSTRAP_SSO_[A-Z_]+/g) ?? [])];

describe('operator SSO variables', () => {
  it('reads eight variables', () => {
    expect(names).toHaveLength(8);
  });

  it.each(names)('%s has a docs row and both secret contract entries', (name) => {
    expect(docs.filter((line) => line.startsWith(`| \`${name}\` `))).toHaveLength(1);
    expect(secretspec.filter((line) => line.startsWith(`${name} = { description`))).toHaveLength(1);
    expect(secretspec.filter((line) => line === `${name} = { default = "" }`)).toHaveLength(1);
  });
});
