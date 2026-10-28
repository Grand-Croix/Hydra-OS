import { describe, expect, it } from 'vitest';
import { HEARTBEAT_OBSERVATION_GAP_MS } from '../heartbeat-monitor.types';
import { continuesObservation, type HeartbeatObservationState } from '../heartbeat-observation';

const now = new Date('2026-09-30T12:00:00.000Z');
const state: HeartbeatObservationState = {
  zoneId: 'zone-a',
  isLeader: true,
  netbirdIp: '100.64.0.1',
  brokkrWorkerVersion: '1.4.2',
  brokkrLiveVersion: '26.04',
  osImageVersion: 'img-1',
};

function seenAgo(ms: number) {
  return { ...state, lastSeenAt: new Date(now.getTime() - ms) };
}

describe('continuesObservation', () => {
  it('continues an unchanged state seen within the gap', () => {
    expect(continuesObservation(seenAgo(60_000), { ...state }, now)).toBe(true);
  });

  it('continues an unchanged state seen exactly one gap ago', () => {
    expect(continuesObservation(seenAgo(HEARTBEAT_OBSERVATION_GAP_MS), { ...state }, now)).toBe(true);
  });

  it('breaks an unchanged state last seen beyond the gap', () => {
    expect(continuesObservation(seenAgo(HEARTBEAT_OBSERVATION_GAP_MS + 1), { ...state }, now)).toBe(false);
  });

  it.each<[string, Partial<HeartbeatObservationState>]>([
    ['zoneId', { zoneId: 'zone-b' }],
    ['isLeader', { isLeader: false }],
    ['netbirdIp', { netbirdIp: '100.64.0.2' }],
    ['brokkrWorkerVersion', { brokkrWorkerVersion: '1.5.0' }],
    ['brokkrLiveVersion', { brokkrLiveVersion: '26.10' }],
    ['osImageVersion', { osImageVersion: 'img-2' }],
  ])('breaks the observation when %s changes', (_field, change) => {
    expect(continuesObservation(seenAgo(60_000), { ...state, ...change }, now)).toBe(false);
  });
});
