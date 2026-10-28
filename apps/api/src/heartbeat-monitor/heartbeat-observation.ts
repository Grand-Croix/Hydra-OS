import type { BridgeHeartbeat } from '@repo/database';
import { HEARTBEAT_OBSERVATION_GAP_MS } from './heartbeat-monitor.types';

const OBSERVATION_STATE_FIELDS = [
  'zoneId',
  'isLeader',
  'netbirdIp',
  'brokkrWorkerVersion',
  'brokkrLiveVersion',
  'osImageVersion',
] as const;

export type HeartbeatObservationState = Pick<BridgeHeartbeat, (typeof OBSERVATION_STATE_FIELDS)[number]>;

export function continuesObservation(
  prior: HeartbeatObservationState & Pick<BridgeHeartbeat, 'lastSeenAt'>,
  next: HeartbeatObservationState,
  now: Date,
): boolean {
  return (
    now.getTime() - prior.lastSeenAt.getTime() <= HEARTBEAT_OBSERVATION_GAP_MS &&
    OBSERVATION_STATE_FIELDS.every((field) => prior[field] === next[field])
  );
}
