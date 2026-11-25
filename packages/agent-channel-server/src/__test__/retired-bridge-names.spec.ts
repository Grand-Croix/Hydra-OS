// Pins the one-release compatibility promise of this package: every exported name that carried the old
// product word still exists and is the same type as its replacement, so an importer in another app
// compiles and behaves unchanged. A later edit that drops an alias fails here.
import { describe, expect, expectTypeOf, it } from 'vitest';

import type { BridgeSubject, ZctrlSubject } from '../auth-subject';
// Through the package entry, because the barrel re-exports this module by an explicit name list: a name
// dropped there would leave the app that imports it broken while an internal-path import stayed green.
import type { BridgeRegistryReaderPort, ZctrlRegistryReaderPort } from '../index';
import { buildEndpoints } from '../topology/endpoints';
import type {
  BridgeEndpoint,
  BridgeSnapshot,
  BridgeSnapshotEntry,
  ZctrlSnapshot,
  ZctrlSnapshotEntry,
  ZoneControllerTopologyEndpoint,
} from '../topology/topology-types';

describe('retired bridge names', () => {
  it('keeps the deprecated type aliases assignable in both directions', () => {
    const subject: ZctrlSubject = { kind: 'bridge', bridgeId: 'bridge-7', issuedAt: 1 };
    const legacySubject: BridgeSubject = subject;
    expect(legacySubject).toBe(subject);

    const endpoint: ZoneControllerTopologyEndpoint = { address: 'bridge-1:443', bridgeId: 'bridge-1' };
    const legacyEndpoint: BridgeEndpoint = endpoint;
    expect(legacyEndpoint).toBe(endpoint);

    const entry: ZctrlSnapshotEntry = ['bridge-1', [{ iface: 'eth0' }]];
    const legacyEntry: BridgeSnapshotEntry = entry;
    expect(legacyEntry).toBe(entry);

    const snapshot: ZctrlSnapshot = [entry];
    const legacySnapshot: BridgeSnapshot = snapshot;
    expect(legacySnapshot).toBe(snapshot);
  });

  it('keeps the deprecated reader port assignable to the new one', () => {
    expectTypeOf<BridgeRegistryReaderPort>().toMatchTypeOf<ZctrlRegistryReaderPort>();
    expectTypeOf<ZctrlRegistryReaderPort>().toMatchTypeOf<BridgeRegistryReaderPort>();
  });

  it('keeps buildEndpoints returning the topology endpoint the port declares', () => {
    const endpoints: readonly ZoneControllerTopologyEndpoint[] = buildEndpoints(['bridge-1'], 443);
    expect(endpoints).toEqual([{ address: 'bridge-1:443', bridgeId: 'bridge-1' }]);
  });
});
