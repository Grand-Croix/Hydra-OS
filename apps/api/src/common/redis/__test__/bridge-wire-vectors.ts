// Loads a sha256-pinned golden wire corpus from apps/bridge/test-vectors, which the hub reads until the corpora move into
// the shared protocol package, and validates it with the caller's schema.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { z } from 'zod';

const VECTORS_DIR = resolve(__dirname, '..', '..', '..', '..', '..', 'bridge', 'test-vectors');

export function loadBridgeWireVectors<T>(name: string, sha256: string, schema: z.ZodType<T>): T {
  const bytes = readFileSync(resolve(VECTORS_DIR, `${name}.json`));
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== sha256) {
    throw new Error(`corpus ${name}: sha256 mismatch: expected ${sha256}, got ${actual}`);
  }
  return schema.parse(JSON.parse(bytes.toString('utf8')));
}
