// Pins spokeStorageFor to the per-slot storage rule in devenv/modules/spoke-paths.nix, so the tree the
// lab hands its engine children never drifts from the one the spoke and fleet.nix use.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { spokeStorageFor } from '../ports';

const SPOKE_PATHS_NIX = join(__dirname, '..', '..', '..', '..', 'devenv', 'modules', 'spoke-paths.nix');
const STORAGE_RULE = /storage = if slot == 0 then "([^"]+)" else "([^"$]+)\$\{toString slot\}";/;

function nixStorageRule(): { slot0: string; prefix: string } {
  const match = STORAGE_RULE.exec(readFileSync(SPOKE_PATHS_NIX, 'utf8'));
  if (!match) throw new Error(`storage rule not found in ${SPOKE_PATHS_NIX}`);
  return { slot0: match[1], prefix: match[2] };
}

describe('spokeStorageFor matches spoke-paths.nix', () => {
  it('derives the slot 0 tree spoke-paths.nix names', () => {
    expect(spokeStorageFor(0)).toBe(nixStorageRule().slot0);
  });

  it.each([1, 7, 46])('derives the slot %i tree spoke-paths.nix names', (slot) => {
    expect(spokeStorageFor(slot)).toBe(`${nixStorageRule().prefix}${slot}`);
  });
});
