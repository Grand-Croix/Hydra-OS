import { useRef, useState } from 'react';

import { type GateView } from '@/components/console';
import { streamPaths, type StackOp } from '@/contract';
import { tsr } from '@/lib/api';
import { activeJobsFromBody, responseStatus, thrownBody, thrownBodyError } from '@/lib/errors';
import { useApplyConfirm } from '@/lib/use-apply-confirm';
import { useHostToken } from '@/lib/use-host-token';
import { useLogStream } from '@/lib/use-log-stream';
import { usePoll } from '@/lib/use-poll';
import { clearRecreating, markRecreating, RECREATE_OP_IDS } from '@/lib/use-restart-state';

// the registry is static, so this is a recovery poll: reinit/reset/purge take the API down, and a failed
// fetch otherwise refuses every launch until the route remounts
export const OPS_POLL_MS = 30_000;

export type LogStream = ReturnType<typeof useLogStream>;
export type LaunchOpts = { allowDataLoss?: boolean; force?: boolean };

// fleet-apply's consent is the plan modal, not the destructive gate: only the recomputed plan knows
// whether this apply wipes a disk, and allowDataLoss carries that answer to the server.
const PLAN_CONFIRMED_OP = 'fleet-apply';

export const forceFlipMessage = (n: number): string =>
  `${n} saga job${n === 1 ? '' : 's'} still in flight across the zones. Force the plane flip anyway? This may strand those jobs.`;

type PendingGate = { op: StackOp; needsPassword: boolean };
type RunBody = { allowDataLoss: boolean; force: boolean; confirmDestructive: boolean };

/** The one path from a button to startStackRun: plan modal → destructive/sudo gate → POST → error →
 *  the run's log stream. A caller that owns a log pane hands its stream in; otherwise render `stream`. */
export function useLaunchOp({ onError, stream: callerStream }: { onError: (msg: string) => void; stream?: LogStream }) {
  const ops = tsr.listStackOps.useQuery({ queryKey: ['stack-ops'], refetchInterval: usePoll(OPS_POLL_MS) });
  const sudo = tsr.getSudoStatus.useQuery({ queryKey: ['sudo'] });
  const start = tsr.startStackRun.useMutation();
  const cacheSudo = tsr.cacheSudo.useMutation();
  const hostGate = useHostToken('Caching a sudo password');
  const { confirmApply, prompt } = useApplyConfirm();
  // hooks cannot be conditional; an unopened stream holds no connection, so the unused one is free
  const ownStream = useLogStream();
  const stream = callerStream ?? ownStream;

  const [pending, setPending] = useState<PendingGate | null>(null);
  const [password, setPassword] = useState('');
  const [gateError, setGateError] = useState('');
  const resolveGate = useRef<((ok: boolean) => void) | null>(null);

  const allOps = ops.data?.status === 200 ? ops.data.body : [];

  const settleGate = (ok: boolean) => {
    setPending(null);
    setPassword('');
    setGateError('');
    resolveGate.current?.(ok);
    resolveGate.current = null;
  };

  const askGate = (gate: PendingGate) =>
    new Promise<boolean>((resolve) => {
      // one gate at a time: a newer launch supersedes a pending one, which resolves false and aborts
      resolveGate.current?.(false);
      resolveGate.current = resolve;
      setPassword('');
      setGateError('');
      setPending(gate);
    });

  // refetched at launch: the cached sudo timestamp may have expired since mount
  const sudoCached = async (): Promise<boolean> => {
    const fresh = await sudo.refetch();
    return fresh.data?.status === 200 && fresh.data.body.available;
  };

  const post = async (op: StackOp, body: RunBody): Promise<string | null> => {
    const recreates = RECREATE_OP_IDS.includes(op.id);
    // stamped before the request: these ops kill this API, so there may be no response to react to
    if (recreates) markRecreating(op.id);
    try {
      const res = await start.mutateAsync({ body: { opId: op.id, ...body } });
      stream.open(streamPaths.run(res.body.runId));
      return res.body.runId;
    } catch (err) {
      // the server marker is authoritative for a recreation really in flight, and it just refused this one
      if (recreates) clearRecreating();
      // only the fleet-planes flip answers 409 with activeJobs; lane contention must not offer a force
      const activeJobs = responseStatus(err) === 409 ? activeJobsFromBody(thrownBody(err)) : 0;
      if (activeJobs > 0) {
        const forced = await prompt(forceFlipMessage(activeJobs));
        return forced ? post(op, { ...body, force: true }) : null;
      }
      // an empty server message is a deliberate suppression
      const msg = thrownBodyError(err) ?? 'start failed';
      if (msg) onError(msg);
      return null;
    }
  };

  const launch = async (opId: string, opts: LaunchOpts = {}): Promise<string | null> => {
    const op = allOps.find((o) => o.id === opId);
    // the catalog is the authority on destructive and sudo, so an op it does not list is not launched blind
    if (!op) {
      onError(`the op registry does not list '${opId}', so it cannot be launched from here`);
      return null;
    }
    let allowDataLoss = opts.allowDataLoss ?? false;
    if (op.id === PLAN_CONFIRMED_OP) {
      const consent = await confirmApply();
      if (!consent.proceed) return null;
      allowDataLoss = consent.allowDataLoss;
    }
    const needsPassword = op.needsSudo && !(await sudoCached());
    if ((op.destructive || needsPassword) && !(await askGate({ op, needsPassword }))) return null;
    // a destructive op only gets here through a confirmed gate, so this is the operator's answer
    return post(op, { allowDataLoss, force: opts.force ?? false, confirmDestructive: op.destructive });
  };

  const confirmGate = () => {
    if (!pending) return;
    if (!pending.needsPassword) {
      settleGate(true);
      return;
    }
    if (hostGate.blocked) {
      hostGate.ask();
      settleGate(false);
      return;
    }
    cacheSudo.mutate(
      { body: { password }, extraHeaders: { 'x-lab-token': hostGate.token } },
      {
        onSuccess: (res) => {
          if (res.status === 200 && res.body.ok) {
            void sudo.refetch();
            settleGate(true);
          } else if (hostGate.noteRefusal(res.status, res.body)) {
            settleGate(false);
          } else {
            setGateError('sudo password rejected');
          }
        },
        // the ts-rest client rejects every non-2xx, so a 401 rejection and a 429 throttle both land
        // here — surface the server's own message, which names the cooldown's seconds remaining.
        onError: (err: unknown) => {
          // the prompt replaces the gate: it renders outside the modal, which would cover it
          if (hostGate.noteThrownRefusal(err)) {
            settleGate(false);
            return;
          }
          setGateError(thrownBodyError(err) ?? 'failed to validate sudo');
        },
      },
    );
  };

  const gate: GateView | null = pending
    ? {
        label: pending.op.label,
        destructive: pending.op.destructive,
        description: (
          <>
            This tears down / wipes state. <span className="font-mono">task {pending.op.task}</span>
          </>
        ),
        needsPassword: pending.needsPassword,
        password,
        setPassword,
        error: gateError,
        busy: cacheSudo.isPending,
        confirm: confirmGate,
        cancel: () => settleGate(false),
      }
    : null;

  return {
    launch,
    stream,
    busy: start.isPending || cacheSudo.isPending,
    gate,
    hostTokenDialog: hostGate.dialog,
  };
}
