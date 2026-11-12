// every core slot id has a host mount (<PluginSlot name>) or a registry read (slots.get) in apps/web/src.
import { CORE_SLOTS } from '@hydrahost/plugin-sdk';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(import.meta.dirname, '../..');
const MOUNT = /<PluginSlot\s+name="([a-z-]+)"/g;
const READ = /slots\.get\('([a-z-]+)'\)/g;
const TEST_FILE = /(^|[\\/])__test__[\\/]|\.(test|spec)\.tsx?$/;

function hostSlotIds(): Set<string> {
  const ids = new Set<string>();
  for (const path of readdirSync(SRC, { recursive: true, encoding: 'utf8' })) {
    if (!/\.tsx?$/.test(path) || TEST_FILE.test(path)) continue;
    const source = readFileSync(join(SRC, path), 'utf8');
    for (const match of [...source.matchAll(MOUNT), ...source.matchAll(READ)]) ids.add(match[1]);
  }
  return ids;
}

describe('core slot mounts', () => {
  it('mounts or reads every core slot in a host page', () => {
    const used = hostSlotIds();

    expect(CORE_SLOTS.map((slot) => slot.id).filter((slot) => !used.has(slot))).toEqual([]);
  });
});
