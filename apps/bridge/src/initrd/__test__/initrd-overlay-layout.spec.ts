import { readdirSync } from 'node:fs';
import { basename, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const MERGED_USR_DIRS = ['bin', 'sbin', 'lib', 'lib32', 'lib64', 'libx32'];
const BRIDGE_ROOT = resolve(__dirname, '..', '..', '..');
const ASSET_OVERLAYS = resolve(BRIDGE_ROOT, 'assets', 'initrd');
const LIVE_OVERLAY = resolve(BRIDGE_ROOT, 'boot', 'initrd-live');

function overlayTrees(): string[] {
  const packed = readdirSync(ASSET_OVERLAYS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => resolve(ASSET_OVERLAYS, entry.name));
  return [...packed, LIVE_OVERLAY];
}

describe('initrd overlay layout', () => {
  it('finds the packed overlay trees and the live source tree', () => {
    expect(overlayTrees().map((tree) => basename(tree))).toEqual(
      expect.arrayContaining(['brokkr-discovery', 'initrd-live']),
    );
  });

  it.each(overlayTrees())('%s has no top-level entry that would replace a merged-usr symlink', (tree) => {
    expect(readdirSync(tree).filter((entry) => MERGED_USR_DIRS.includes(entry))).toEqual([]);
  });
});
