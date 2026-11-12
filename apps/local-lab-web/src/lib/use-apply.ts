import { useState } from 'react';

import { streamPaths, type ApplyAction, type ApplyPlan, type FleetPending } from '@/contract';
import { applyRows, type ApplyRow } from '@/features/config/apply-model';
import { tsr } from '@/lib/api';
import { useConfigDraft } from '@/lib/config-draft';
import { errorMessage, thrownBodyError } from '@/lib/errors';
import { useFleetLane } from '@/lib/use-fleet-lane';
import { useLaunchOp } from '@/lib/use-launch-op';
import { usePoll } from '@/lib/use-poll';
import { useRunTracker, type RunEnd } from '@/lib/use-run-tracker';

const PENDING_POLL_MS = 5000;

const LIVE_PLAN_SEVERITIES: ReadonlySet<FleetPending['severity']> = new Set(['hot-appliable', 'needs-full-rebuild']);

/** The engine's plan for the saved drift, keyed on both digests so a save or an apply refetches it. A
 *  failed read answers null, and callers fall back to the coarse severity. */
export function useLiveFleetPlan(fleet: FleetPending | null): ApplyPlan | null {
  const planQ = tsr.getFleetApplyPlan.useQuery({
    queryKey: ['fleet-apply-plan', fleet?.desiredDigest, fleet?.appliedDigest],
    // a degraded pending has no desired digest, and the route throws on the render that degraded it
    enabled: fleet != null && !fleet.inSync && fleet.desiredDigest !== '' && LIVE_PLAN_SEVERITIES.has(fleet.severity),
  });
  return planQ.data?.status === 200 ? planQ.data.body : null;
}

/** One dispatcher for every config apply. The action comes from APPLY_ACTION, so the UI cannot offer a
 *  run that does not clear the row it sits on. */
export function useApply() {
  const { dirtyDomain } = useConfigDraft();
  const pending = tsr.getStackPending.useQuery({
    queryKey: ['stack-pending'],
    refetchInterval: usePoll(PENDING_POLL_MS),
  });
  const fleetCfg = tsr.getFleetConfig.useQuery({
    queryKey: ['fleet-config'],
    refetchInterval: usePoll(PENDING_POLL_MS),
  });
  const fleet = (fleetCfg.data?.status === 200 ? fleetCfg.data.body.pending : null) ?? null;
  const plan = useLiveFleetPlan(fleet);
  const lane = useFleetLane(fleet);
  const reloadSvc = tsr.reloadService.useMutation();
  const redeploy = tsr.redeployStack.useMutation();
  const [applyingOf, setApplyingOf] = useState<string | null>(null);
  const [finished, setFinished] = useState<RunEnd | null>(null);
  const [error, setError] = useState<string | null>(null);
  const launcher = useLaunchOp({ onError: (msg) => setError(msg) });
  const stream = launcher.stream;

  const tracker = useRunTracker({
    // the detach path passes the run before the API dies, so hold busy until the app reconnects.
    holdOnTerminal: stream.logText.includes('the control-center API is going down now'),
    onTerminal: (status) => {
      setFinished(status);
      void pending.refetch();
      void fleetCfg.refetch();
    },
  });

  const tracking = (label: string, runId: string) => {
    setError(null);
    setFinished(null);
    setApplyingOf(label);
    tracker.track(runId);
  };
  const started = (label: string) => (runId: string) => {
    tracking(label, runId);
    stream.open(streamPaths.run(runId));
  };
  const failed = (what: string) => (err: unknown) =>
    setError(thrownBodyError(err) ?? errorMessage(err) ?? `${what} failed to start`);

  const readError =
    pending.error != null
      ? (thrownBodyError(pending.error) ?? 'the request failed')
      : pending.data != null && pending.data.status !== 200
        ? `the endpoint answered ${pending.data.status}`
        : null;

  const body = pending.data?.status === 200 ? pending.data.body : null;
  const rows = applyRows({ pending: body, fleet, plan, dirtyDomain });

  const busy = tracker.active || reloadSvc.isPending || redeploy.isPending || launcher.busy;

  const dispatch = (action: ApplyAction) => {
    if (action.kind === 'reload') {
      reloadSvc.mutate(
        { body: { group: action.group } },
        { onSuccess: (r) => started(`reload ${action.group}`)(r.body.runId), onError: failed('the reload') },
      );
      return;
    }
    if (action.kind === 'redeploy') {
      redeploy.mutate(
        { body: {} },
        { onSuccess: (r) => started('redeploy')(r.body.runId), onError: failed('the redeploy') },
      );
      return;
    }
    // the launcher opens the run's log on this stream itself
    void launcher.launch(action.opId).then((runId) => {
      if (runId !== null) tracking(action.opId, runId);
    });
  };

  const dismiss = () => {
    setApplyingOf(null);
    setFinished(null);
  };

  // the server answers 409 for a run that shares a lane with a running op; reloads and redeploys hold no lane
  const rowConflict = (row: ApplyRow): string | null =>
    row.action?.kind === 'stack-op' ? lane.conflict(row.action.opId) : null;

  const run = (row: ApplyRow) => {
    if (row.action === null || row.blockedBy !== null || busy || rowConflict(row) !== null) return;
    dispatch(row.action);
  };

  /** Start a registry op that no row offers, through the same gate, launcher and tracker as a row. */
  const runOp = (opId: string) => {
    if (busy || lane.conflict(opId) !== null) return;
    dispatch({ kind: 'stack-op', opId });
  };

  return {
    rows,
    run,
    runOp,
    busy,
    conflict: lane.conflict,
    rowConflict,
    fleet,
    dirtyDomain,
    failedApply: lane.failedApply,
    plan,
    applyingOf,
    finished,
    dismiss,
    error,
    readError,
    seeded: body === null ? null : body.seeded,
    gate: launcher.gate,
    hostTokenDialog: launcher.hostTokenDialog,
    stream,
  };
}
