import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as database from '../index';

const PKG_DIR = fileURLToPath(new URL('../..', import.meta.url));
const INTEROP_KEYS = new Set(['default', 'module.exports', '__esModule']);

function requiredKeysInPlainNode(): string[] {
  if (!existsSync(new URL('../../dist/index.js', import.meta.url))) {
    throw new Error('dist/index.js missing — build @repo/database first (`pnpm --filter @repo/database build`).');
  }
  const script = "process.stdout.write(Object.keys(require('@repo/database')).join(','));";
  return execFileSync('node', ['-e', script], { cwd: PKG_DIR, encoding: 'utf8' }).split(',');
}

describe('@repo/database require() in plain Node', () => {
  it('exposes every export of the source module', () => {
    const expected = Object.keys(database).filter((key) => !INTEROP_KEYS.has(key));
    expect(expected).toContain('createPrismaClient');
    const required = requiredKeysInPlainNode();
    expect(expected.filter((key) => !required.includes(key))).toEqual([]);
  }, 120_000);
});
