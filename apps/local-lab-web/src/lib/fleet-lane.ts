import { opsShareLane, type FleetPending, type Run, type StackOp } from '@/contract';

const FLEET_RUN_OPS = new Set(['fleet-apply', 'fleet-rebuild']);

/** The label of a running run the server would answer 409 for if `opId` started now, else null. */
export function laneConflict(opId: string, runs: readonly Run[], ops: readonly StackOp[]): string | null {
  const target = ops.find((o) => o.id === opId);
  if (!target) return null;
  for (const run of runs) {
    if (run.status !== 'running') continue;
    const op = ops.find((o) => o.id === run.opId);
    if (op && opsShareLane(target, op)) return run.label;
  }
  return null;
}

/** Why the fleet reset cannot start now, else undefined. Both Rebuild fleet buttons read this one gate. */
export function fleetResetBlock(gate: {
  dirty: boolean;
  planesChange: boolean;
  conflict: string | null;
}): string | undefined {
  if (gate.dirty) return 'save first';
  // fleet-rebuild refuses while a plane change is pending
  if (gate.planesChange) return 'apply the pending fleet plane change first';
  if (gate.conflict !== null) return `${gate.conflict} is running`;
  return undefined;
}

export type FailedRun = Run & { finishedAt: number };

/** The failed fleet-apply the operator still has to act on, read from the persisted ledger so it
 *  survives a reload. A failed run carries no reason, so a refused apply counts too. */
export function lastFailedFleetApply(runs: readonly Run[], fleet: FleetPending | null): FailedRun | null {
  // fleet-rebuild refuses while a plane change is pending, so the reset would be a dead end there
  if (!fleet || fleet.inSync || fleet.severity === 'planes-change') return null;
  let latest: Run | null = null;
  for (const run of runs) {
    if (FLEET_RUN_OPS.has(run.opId) && (latest === null || run.startedAt > latest.startedAt)) latest = run;
  }
  if (latest === null || latest.opId !== 'fleet-apply' || latest.status !== 'failed') return null;
  const { finishedAt } = latest;
  // appliedAt is epoch seconds; the ledger is ms
  if (finishedAt === null || finishedAt <= (fleet.appliedAt ?? 0) * 1000) return null;
  return { ...latest, finishedAt };
}
