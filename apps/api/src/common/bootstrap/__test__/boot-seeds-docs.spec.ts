// Proves the seed table of the boot seeds page lists the seeds of the runner in the boot order.
// Setup: reads docs/architecture/boot-seeds.md, which the public mirror does not carry; the test skips when it is absent.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { BOOT_SEEDS } from '../boot-seeds';

const page = resolve(__dirname, '../../../../../../docs/architecture/boot-seeds.md');

describe('boot seeds page', () => {
  it.skipIf(!existsSync(page))('lists the seeds of the runner in the boot order', () => {
    const documented = [...readFileSync(page, 'utf8').matchAll(/^\| `([a-z-]+)` +\|/gm)].map((match) => match[1]);

    expect(documented).toEqual(BOOT_SEEDS.map((seed) => seed.name));
  });
});
