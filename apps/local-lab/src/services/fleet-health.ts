// Pure, dependency-free fleet bring-up classification — the fleet analogue of proc-health.ts.
// Composes process-compose state + fleet-progress.json + machine counts into one FleetStatus. No I/O.
import type { FleetProgress } from '../common/pc-schemas';
import {
  dormantSuffix,
  type BringupPhase,
  type BringupStep,
  type FleetHealth,
  type FleetPlanes,
  type FleetStatus,
} from '../contract';
import { isErrorExit, procIsActive, type PcProcess } from './proc-health';

// Taxonomy is contract-owned (Bringup{Phase,Step}/FleetHealth/FleetStatus schemas, Python-parity with
// progress.py); FleetProgress is the disk-JSON boundary shape. Re-exported so importers still resolve here.
export type { BringupPhase, BringupStep, FleetHealth, FleetProgress, FleetStatus };

export function fmtElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m${String(s).padStart(2, '0')}s` : `${s}s`;
}

// a healthy per-node init refreshes updatedAt node by node in well under this
const ENROLLMENT_STALL_SEC = 5 * 60;

/** Status `Error` or a positive non-signal exit: the supervisor crashed, rather than being stopped. */
export function supervisorCrashed(p: PcProcess): boolean {
  return (p.status ?? '').toLowerCase() === 'error' || isErrorExit(p.exit_code);
}

/** The TS twin of local-sim's status.py bringup_ready, the fleet process's own readiness probe. */
export function bringupReady(prog: FleetProgress | null): boolean {
  return prog !== null && prog.phase === 'up' && prog.step === 'ready' && !prog.error;
}

/** A negative exit (SIGTERM stop/cancel) is `stopped`, not `failed` — only status `Error`, a positive non-zero exit, or a recorded engine error counts as a crash.
 *  `spokesDown` names the bridge processes the VMs boot from: running domains whose boot chain is gone are `degraded`, never `ready`. */
export function deriveFleetStatus(
  p: PcProcess | undefined,
  prog: FleetProgress | null,
  machinesExpected: number,
  machinesRunning: number,
  nowMs: number,
  lastError?: string,
  spokesDown: readonly string[] = [],
  opts: { planes?: FleetPlanes | null; unreachable?: number; dormant?: number; dormantOn?: number } = {},
): FleetStatus {
  // the progress record outranks a stale pc exit code: a later apply that brought every machine up supersedes the crash
  const superseded =
    !!p && supervisorCrashed(p) && bringupReady(prog) && machinesExpected > 0 && machinesRunning === machinesExpected;
  const crashed = (!!p && supervisorCrashed(p) && !superseded) || !!prog?.error;
  // a teardown that finished before the crash is not where the fleet is now
  const staleTeardown = crashed && prog?.step === 'tearing-down';
  const elapsedSec =
    prog?.startedAt != null && !staleTeardown ? Math.max(0, Math.round(nowMs / 1000 - prog.startedAt)) : null;
  const dormant = opts.dormant ?? 0;
  const dormantOn = opts.dormantOn ?? 0;
  const base = {
    phase: staleTeardown ? null : (prog?.phase ?? null),
    step: staleTeardown ? null : (prog?.step ?? null),
    label: prog?.label ?? null,
    node: prog?.node ?? null,
    index: prog?.index ?? 0,
    total: prog?.total ?? 0,
    stepOrdinal: prog?.stepOrdinal ?? -1,
    stepCount: prog?.stepCount ?? 0,
    elapsedSec,
    machinesExpected,
    machinesRunning,
    machinesDormant: dormant,
    machinesDormantOn: dormantOn,
    accel: prog?.accel ?? null,
    accelForced: prog?.accelForced ?? null,
  };
  if (!p) return { ...base, health: 'idle', detail: 'not started — click Start' };
  const s = (p.status ?? '').toLowerCase();
  const ready = (p.is_ready ?? '').toLowerCase() === 'ready';
  if (s === 'disabled') return { ...base, health: 'disabled', detail: 'disabled — autoStart off' };
  const active = procIsActive(p);
  // a fleet apply brings the machines up itself and leaves its supervisor exited, cleanly
  const leftUp = !active && !crashed && machinesExpected > 0 && machinesRunning === machinesExpected;
  if ((s === 'running' && ready) || leftUp) {
    const noun = opts.planes?.baremetal ? 'machines' : 'VMs';
    const unreachable = opts.unreachable ?? 0;
    // an unreachable bmc reads as 'unknown', not 'off', so naming it keeps the running count honest
    const counted =
      `${machinesRunning}/${machinesExpected} ${noun} running` +
      (unreachable > 0 ? ` · ${unreachable} unreachable` : '') +
      dormantSuffix(base);
    if (spokesDown.length > 0)
      return {
        ...base,
        health: 'degraded',
        detail: `${counted} · ${spokesDown.join(', ')} down — the ${noun} have no boot chain`,
      };
    return { ...base, health: 'ready', detail: `ready · ${counted}` };
  }
  if (active) {
    const label = prog?.label ?? 'starting';
    const per = prog && prog.total > 0 ? ` (${prog.index}/${prog.total})` : '';
    const el = elapsedSec != null ? ` · ${fmtElapsed(elapsedSec)}` : '';
    return { ...base, health: 'coming-up', detail: `${label}${per}${el}${enrollmentStall(prog, nowMs)}` };
  }
  if (s === 'terminating' || (s === 'completed' && prog?.step === 'tearing-down'))
    return { ...base, health: 'stopped', detail: 'stopping — tearing the fleet down' };
  if (crashed) return { ...base, health: 'failed', detail: prog?.error ?? lastError ?? `exited ${p.exit_code}` };
  // a clean stop's log tail is teardown chatter, never the reason it stopped
  return { ...base, health: 'stopped', detail: 'stopped before powering on — click Start' };
}

/** Per-node init waits on the hub recognizing the zone, which a DB-only wipe breaks silently: Redis and
 *  the spoke keep the old enrollment while the hub has none, and nothing else on the card says so. */
function enrollmentStall(prog: FleetProgress | null, nowMs: number): string {
  if (prog?.step !== 'build-ipxe') return '';
  const idleSec = Math.round(nowMs / 1000 - prog.updatedAt);
  if (idleSec < ENROLLMENT_STALL_SEC) return '';
  return (
    ` · no progress for ${fmtElapsed(idleSec)} — the hub may not hold this zone's enrollment (a DB-only wipe ` +
    'leaves Redis and the spoke on the old one); task local:reset rebuilds both'
  );
}
