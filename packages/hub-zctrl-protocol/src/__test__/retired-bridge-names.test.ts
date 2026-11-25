// Pins the one-release compatibility promise of this package: every name that carried the old product
// word must still be exported and must be the same object as its replacement, so an importer in another
// app compiles and behaves unchanged. A later edit that drops an alias fails here.
import { describe, expect, it } from 'vitest';

import { BRIDGE_TIMESTAMP_UNIT, ZCTRL_TIMESTAMP_UNIT } from '../job-result.js';
import {
  BridgePresenceHashSchema,
  ZoneControllerPresenceHashSchema,
  type BridgePresenceHash,
  type BridgePresenceHashInput,
  type ZoneControllerPresenceHash,
  type ZoneControllerPresenceHashInput,
} from '../presence.js';
import { BRIDGE_OWNED, ZCTRL_OWNED } from '../saga-payloads.js';

// Type aliases have no runtime value, so their parity is a compile-time assertion: this file is
// type-checked by the package tsconfig, and a dropped type alias stops it from compiling.
const samePresenceHashType = (hash: ZoneControllerPresenceHash): BridgePresenceHash => hash;
const samePresenceHashInputType = (hash: BridgePresenceHashInput): ZoneControllerPresenceHashInput => hash;

describe('retired bridge names', () => {
  it('keeps the presence hash schema as the same object', () => {
    expect(BridgePresenceHashSchema).toBe(ZoneControllerPresenceHashSchema);
  });

  it('keeps the timestamp unit as the same string', () => {
    expect(BRIDGE_TIMESTAMP_UNIT).toBe(ZCTRL_TIMESTAMP_UNIT);
    expect(BRIDGE_TIMESTAMP_UNIT).toBe(
      'Epoch seconds (not milliseconds) — the zone controller sends Date.now() / 1000',
    );
  });

  it('keeps the bridge-owned marker as the same value, with its wire bytes', () => {
    expect(BRIDGE_OWNED).toBe(ZCTRL_OWNED);
    expect(BRIDGE_OWNED).toBe('bridgeOwned');
  });

  it('keeps the type aliases assignable in both directions', () => {
    const hash = { instance_id: 'zctrl-a' };
    expect(samePresenceHashType(hash)).toBe(hash);
    expect(samePresenceHashInputType(hash)).toEqual({ instance_id: 'zctrl-a' });
  });
});
