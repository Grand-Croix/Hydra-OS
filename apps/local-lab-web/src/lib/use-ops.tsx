import { useState } from 'react';

import type { StackOp } from '@/contract';
import { tsr } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { OPS_POLL_MS, useLaunchOp, type LogStream } from '@/lib/use-launch-op';
import { usePoll } from '@/lib/use-poll';

export { OPS_POLL_MS };

// every reader of the stack run ledger spreads this: tsr keys the cache on queryKey alone, so a reader
// with different queryData under the same key would overwrite the entry /stack, /fleet and /config share
export const STACK_RUNS_QUERY = {
  queryKey: ['runs', 'stack'],
  queryData: { query: { section: 'stack', limit: 100 } },
} as const;

export function useOps(
  section: 'stack' | 'fleet',
  onRun: (opId: string, runId: string) => void,
  onError?: (msg: string) => void,
  stream?: LogStream,
) {
  // The registry is static, so this interval is purely a recovery poll: reinit/reset/purge take the
  // API down, and a failed fetch otherwise leaves every op section empty until the route remounts.
  const ops = tsr.listStackOps.useQuery({ queryKey: ['stack-ops'], refetchInterval: usePoll(OPS_POLL_MS) });
  const runs = tsr.listRuns.useQuery({ ...STACK_RUNS_QUERY, refetchInterval: usePoll(2000) });
  // registry ops always mint stack-section runs; discover, reset, power, heal and layer runs are
  // minted in the fleet section under opIds the registry never lists, so the opId filter drops them.
  const fleetRuns = tsr.listRuns.useQuery({
    queryKey: ['runs', 'fleet'],
    queryData: { query: { section: 'fleet', limit: 100 } },
    enabled: section === 'fleet',
    refetchInterval: usePoll(2000),
  });
  const cancelMut = tsr.cancelRun.useMutation();
  const launcher = useLaunchOp({ onError: (msg) => onError?.(msg), stream });

  const [activeOp, setActiveOp] = useState<string | null>(null);

  const allOps = ops.data?.status === 200 ? ops.data.body : [];
  const opList = allOps.filter((o) => o.section === section);
  const opIds = new Set(opList.map((o) => o.id));
  const allRuns = runs.data?.status === 200 ? runs.data.body : [];
  const opRuns = allRuns.filter((r) => opIds.has(r.opId));
  const domainRuns = section === 'fleet' && fleetRuns.data?.status === 200 ? fleetRuns.data.body : [];
  const runList = [...opRuns, ...domainRuns].sort((a, b) => b.startedAt - a.startedAt);
  const runningOpIds = new Set(allRuns.filter((r) => r.status === 'running').map((r) => r.opId));
  const activeRun = opRuns.find((r) => r.status === 'running') ?? null;

  const launch = async (opId: string): Promise<void> => {
    const runId = await launcher.launch(opId);
    if (runId === null) return;
    setActiveOp(opId);
    onRun(opId, runId);
    void runs.refetch();
  };

  const cancelRun = (runId: string) =>
    cancelMut.mutate(
      { params: { runId }, body: {} },
      {
        onSuccess: () => void runs.refetch(),
        onError: (e) => onError?.(`cancel failed — ${errorMessage(e) ?? 'request failed'}`),
      },
    );

  const onOpClick = (op: StackOp) => void launch(op.id);

  return {
    opList,
    allOps,
    // a dead query renders identically to an empty registry, so the caller needs both to tell them
    // apart; errText's shape is what the shared ErrorBanner consumes.
    opsData: ops.data,
    opsError: ops.error,
    runList,
    runningOpIds,
    activeOp,
    activeRun,
    isPending: launcher.busy,
    gate: launcher.gate,
    hostTokenDialog: launcher.hostTokenDialog,
    launch,
    onOpClick,
    cancelRun,
  };
}
