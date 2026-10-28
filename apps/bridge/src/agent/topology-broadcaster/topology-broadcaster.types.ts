import type { BridgeSnapshot, TopologyServerMessage } from '@repo/agent-channel-server';

export type { PeerAnchorPort } from '../../bridge-network/peer-anchor-resolver';

// Wire-level shapes moved to the shared agent-channel package; re-exported for app consumers.
export type {
  BridgeEndpoint,
  BridgeSnapshot,
  BridgeSnapshotEntry,
  HostsEntry,
  InterfaceEntry,
  PeerHostsResult,
  TopologyServerMessage,
  TopologyUpdateMessage,
} from '@repo/agent-channel-server';

export type LogKind = 'initial' | 'unchanged' | 'change';

export interface SnapshotDiff {
  shouldBroadcast: boolean;
  added: ReadonlySet<string>;
  removed: ReadonlySet<string>;
  logKind: LogKind;
}

export interface SessionHandle {
  peerIp: string | null;
  enqueue: (msg: TopologyServerMessage) => boolean;
}

export interface ConnectionRegistryPort {
  snapshotSessionHandles(): Promise<readonly SessionHandle[]>;
}

export interface BridgeRegistryReaderPort {
  getAllBridgeHostnames(jobId: string): Promise<readonly string[]>;
  getBridgeRegistrySnapshot(jobId: string): Promise<BridgeSnapshot>;
}

export interface TopologyBroadcasterLogger {
  debug(msg: string, jobId: string): void | Promise<void>;
  info(msg: string, jobId: string): void | Promise<void>;
  warning(msg: string, jobId: string): void | Promise<void>;
}

export interface GrpcConfigPort {
  externalPort: number;
}
