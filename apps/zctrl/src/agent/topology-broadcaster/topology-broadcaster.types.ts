import type { TopologyServerMessage, ZctrlSnapshot } from '@repo/agent-channel-server';

export type { PeerAnchorPort } from '../../zctrl-network/peer-anchor-resolver';

// Wire-level shapes moved to the shared agent-channel package; re-exported for app consumers.
export type {
  HostsEntry,
  InterfaceEntry,
  PeerHostsResult,
  TopologyServerMessage,
  TopologyUpdateMessage,
  ZctrlSnapshot,
  ZctrlSnapshotEntry,
  ZoneControllerTopologyEndpoint,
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

export interface ZctrlRegistryReaderPort {
  getAllZctrlHostnames(jobId: string): Promise<readonly string[]>;
  getZctrlRegistrySnapshot(jobId: string): Promise<ZctrlSnapshot>;
}

export interface TopologyBroadcasterLogger {
  debug(msg: string, jobId: string): void | Promise<void>;
  info(msg: string, jobId: string): void | Promise<void>;
  warning(msg: string, jobId: string): void | Promise<void>;
}

export interface GrpcConfigPort {
  externalPort: number;
}
