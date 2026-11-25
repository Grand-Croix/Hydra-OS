import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll } from 'vitest';

import { DERIVED_VARS, SANDBOX_VARS } from './sandbox-vars';

const root = mkdtempSync(join(tmpdir(), 'lab-test-sandbox-'));
for (const [name, leaf] of Object.entries(SANDBOX_VARS)) {
  const dir = join(root, leaf);
  mkdirSync(dir);
  process.env[name] = dir;
}
for (const name of DERIVED_VARS) delete process.env[name];

afterAll(() => rmSync(root, { recursive: true, force: true }));
