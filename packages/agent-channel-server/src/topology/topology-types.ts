// Wire-level topology shapes shared by the servicer, dispatcher consumers, and the app's broadcaster.

// Named apart from the protocol package's `ZoneControllerEndpoint`: that one is the Zod payload with the
// snake_case wire key, while this one keeps the camelCase member that every in-repo consumer reads.
export interface ZoneControllerTopologyEndpoint {
  address: string;
  bridgeId: string;
}

export interface HostsEntry {
  ip: string;
  hostname: string;
}

export interface PeerHostsResult {
  hostsEntries: HostsEntry[];
  missingZctrls: string[];
}

// Resolves a routed peer's live-interface anchor IP; implemented by the app (zctrl-network).
export interface PeerAnchorPort {
  resolve(clientIp: string): Promise<string | null>;
}

export interface InterfaceEntry {
  iface?: string;
  mac?: string;
  subnet?: string;
  ip?: string;
}

export type ZctrlSnapshotEntry = readonly [hostname: string, interfaces: readonly unknown[]];

export type ZctrlSnapshot = readonly ZctrlSnapshotEntry[];

export interface TopologyUpdateMessage {
  bridges: readonly ZoneControllerTopologyEndpoint[];
  hostsEntries: readonly HostsEntry[];
}

export interface TopologyServerMessage {
  topologyUpdate: TopologyUpdateMessage;
}

/** @deprecated Use `ZoneControllerTopologyEndpoint`. */
export type BridgeEndpoint = ZoneControllerTopologyEndpoint;
/** @deprecated Use `ZctrlSnapshotEntry`. */
export type BridgeSnapshotEntry = ZctrlSnapshotEntry;
/** @deprecated Use `ZctrlSnapshot`. */
export type BridgeSnapshot = ZctrlSnapshot;
