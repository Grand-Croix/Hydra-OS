import type { FleetPending } from '@/contract';
import { tsr } from '@/lib/api';
import { laneConflict, lastFailedFleetApply, type FailedRun } from '@/lib/fleet-lane';
import { OPS_POLL_MS } from '@/lib/use-launch-op';
import { STACK_RUNS_QUERY } from '@/lib/use-ops';
import { usePoll } from '@/lib/use-poll';

/** Lane busy and the failed fleet apply, both read from server state so a reload keeps them. */
export function useFleetLane(fleet: FleetPending | null): {
  conflict: (opId: string) => string | null;
  failedApply: FailedRun | null;
} {
  const ops = tsr.listStackOps.useQuery({ queryKey: ['stack-ops'], refetchInterval: usePoll(OPS_POLL_MS) });
  const runs = tsr.listRuns.useQuery({ ...STACK_RUNS_QUERY, refetchInterval: usePoll(2000) });
  const opList = ops.data?.status === 200 ? ops.data.body : [];
  const runList = runs.data?.status === 200 ? runs.data.body : [];
  return {
    conflict: (opId) => laneConflict(opId, runList, opList),
    failedApply: lastFailedFleetApply(runList, fleet),
  };
}
