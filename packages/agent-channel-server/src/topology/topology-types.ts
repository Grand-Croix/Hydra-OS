// Wire-level topology shapes shared by the servicer, dispatcher consumers, and the app's broadcaster.

export interface BridgeEndpoint {
  address: string;
  bridgeId: string;
}

export interface HostsEntry {
  ip: string;
  hostname: string;
}

export interface PeerHostsResult {
  hostsEntries: HostsEntry[];
  missingBridges: string[];
}

// Resolves a routed peer's live-interface anchor IP; implemented by the app (bridge-network).
export interface PeerAnchorPort {
  resolve(clientIp: string): Promise<string | null>;
}

export interface InterfaceEntry {
  iface?: string;
  mac?: string;
  subnet?: string;
  ip?: string;
}

export type BridgeSnapshotEntry = readonly [hostname: string, interfaces: readonly unknown[]];

export type BridgeSnapshot = readonly BridgeSnapshotEntry[];

export interface TopologyUpdateMessage {
  bridges: readonly BridgeEndpoint[];
  hostsEntries: readonly HostsEntry[];
}

export interface TopologyServerMessage {
  topologyUpdate: TopologyUpdateMessage;
}
