import { describe, expect, it } from 'vitest';

import type { FleetPending, Run, StackOp } from '@/contract';
import { fleetResetBlock, laneConflict, lastFailedFleetApply } from './fleet-lane';

const op = (over: Partial<StackOp> & Pick<StackOp, 'id'>): StackOp => ({
  label: over.id,
  task: over.id,
  description: 'd',
  section: 'stack',
  group: 'bringup',
  destructive: false,
  needsSudo: false,
  lanes: [over.section ?? 'stack'],
  ...over,
});

const OPS: StackOp[] = [
  op({ id: 'up' }),
  op({ id: 'reconcile', group: 'status' }),
  op({ id: 'reinit', group: 'destructive', destructive: true, lanes: ['stack', 'fleet'] }),
  op({ id: 'fleet-apply', section: 'fleet' }),
  op({ id: 'fleet-rebuild', section: 'fleet', group: 'destructive', destructive: true }),
];

const run = (over: Partial<Run> & Pick<Run, 'opId'>): Run => ({
  runId: `r-${over.opId}`,
  section: 'stack',
  label: over.opId,
  status: 'running',
  startedAt: 1_000_000,
  finishedAt: null,
  exitCode: null,
  nodeIndex: null,
  origin: null,
  hasLog: true,
  hasResult: false,
  ...over,
});

const fleet = (over: Partial<FleetPending> = {}): FleetPending => ({
  inSync: false,
  severity: 'hot-appliable',
  desiredDigest: 'a',
  appliedDigest: 'b',
  appliedAt: 500,
  summary: { added: 0, removed: 0, changed: 1, unchanged: 3 },
  nodes: { added: [], removed: [], changed: [] },
  network: { changed: false, fields: [] },
  note: null,
  ...over,
});

const failedApply = (over: Partial<Run> = {}): Run =>
  run({ opId: 'fleet-apply', status: 'failed', startedAt: 900_000, finishedAt: 1_000_000, exitCode: 1, ...over });

describe('laneConflict', () => {
  it('a running reinit blocks fleet-rebuild because reinit holds the fleet lane', () => {
    expect(laneConflict('fleet-rebuild', [run({ opId: 'reinit', label: 'reinit (nuke)' })], OPS)).toBe('reinit (nuke)');
  });

  it('a running stack-only op does not block fleet-apply', () => {
    expect(laneConflict('fleet-apply', [run({ opId: 'up' })], OPS)).toBeNull();
  });

  it('a running status op never blocks', () => {
    expect(laneConflict('up', [run({ opId: 'reconcile' })], OPS)).toBeNull();
  });

  it('an unknown running opId is ignored', () => {
    expect(laneConflict('fleet-apply', [run({ opId: 'fleet-discover' })], OPS)).toBeNull();
  });

  it('a finished run on the same lane does not block', () => {
    expect(laneConflict('fleet-apply', [run({ opId: 'fleet-rebuild', status: 'passed' })], OPS)).toBeNull();
  });

  it('an op missing from the catalog never conflicts', () => {
    expect(laneConflict('nope', [run({ opId: 'fleet-rebuild' })], OPS)).toBeNull();
  });
});

describe('lastFailedFleetApply', () => {
  it('a failed fleet-apply after the last good apply is reported while the fleet is out of sync', () => {
    const failed = failedApply();
    expect(lastFailedFleetApply([failed], fleet())).toEqual(failed);
  });

  it('a failed fleet-apply is hidden once the fleet is in sync', () => {
    expect(lastFailedFleetApply([failedApply()], fleet({ inSync: true, severity: 'in-sync' }))).toBeNull();
  });

  it('a failed fleet-apply is hidden on planes-change', () => {
    expect(lastFailedFleetApply([failedApply()], fleet({ severity: 'planes-change' }))).toBeNull();
  });

  it('a failed fleet-apply is hidden without a fleet', () => {
    expect(lastFailedFleetApply([failedApply()], null)).toBeNull();
  });

  it('a later fleet-rebuild run hides the earlier failed apply', () => {
    const rebuild = run({ opId: 'fleet-rebuild', status: 'failed', startedAt: 1_100_000, finishedAt: 1_200_000 });
    expect(lastFailedFleetApply([rebuild, failedApply()], fleet())).toBeNull();
  });

  it('a later passed fleet-apply hides the earlier failure', () => {
    const passed = failedApply({ runId: 'r2', status: 'passed', startedAt: 1_100_000, finishedAt: 1_200_000 });
    expect(lastFailedFleetApply([failedApply(), passed], fleet())).toBeNull();
  });

  it('a cancelled or orphaned apply is not reported', () => {
    expect(lastFailedFleetApply([failedApply({ status: 'cancelled' })], fleet())).toBeNull();
    expect(lastFailedFleetApply([failedApply({ status: 'orphaned' })], fleet())).toBeNull();
  });

  it('a failure older than appliedAt (seconds vs ms) is not reported', () => {
    expect(lastFailedFleetApply([failedApply({ finishedAt: 400_000 })], fleet({ appliedAt: 500 }))).toBeNull();
    expect(lastFailedFleetApply([failedApply({ finishedAt: 600_000 })], fleet({ appliedAt: 500 }))).not.toBeNull();
  });

  it('add-node runs are not counted as fleet applies', () => {
    const add = run({ opId: 'fleet-add-commissioning', status: 'failed', startedAt: 1_100_000, finishedAt: 1_200_000 });
    expect(lastFailedFleetApply([add], fleet())).toBeNull();
  });
});

describe('fleetResetBlock', () => {
  const gate = { dirty: false, planesChange: false, conflict: null };

  it('allows the reset when nothing blocks it', () => {
    expect(fleetResetBlock(gate)).toBeUndefined();
  });

  it('names the first blocker in the order save, plane change, running op', () => {
    expect(fleetResetBlock({ dirty: true, planesChange: true, conflict: 'reinit' })).toBe('save first');
    expect(fleetResetBlock({ ...gate, planesChange: true, conflict: 'reinit' })).toBe(
      'apply the pending fleet plane change first',
    );
    expect(fleetResetBlock({ ...gate, conflict: 'reinit' })).toBe('reinit is running');
  });
});
