import type { Logger } from '@nestjs/common';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';

import { ApplyClassSchema } from '@repo/local-lab-contract';
import { getErrorMessage, isRecord } from '@repo/utils';
import { writeSnapshot } from './applied-snapshot';
import { devenvRoot } from './paths';

export const RestartWipeSchema = z.enum(['stack-wipe-data', 'stack-reset', 'stack-purge', 'stack-reslot']);
export type RestartWipe = z.infer<typeof RestartWipeSchema>;

export const RestartPhaseSchema = z.enum(['down', 'wipe', 'up', 'reconcile']);
export type RestartPhase = z.infer<typeof RestartPhaseSchema>;

export const RestartLauncherKindSchema = z.enum(['launchctl', 'systemd-run', 'fork']);
export type RestartLauncherKind = z.infer<typeof RestartLauncherKindSchema>;

/** The classes a recreate is credited with, and the overlay as it stood at launch, so a save landing
 *  while the runner works stays pending. */
export const RestartAppliesSchema = z.object({
  classes: z.array(ApplyClassSchema).readonly(),
  captured: z.record(z.string(), z.string()),
});
export type RestartApplies = z.infer<typeof RestartAppliesSchema>;

// the lab writes the fields up to `applies` before the launch; from then on only
// devenv/scripts/stack-restart-runner.sh writes, so progress stays readable while the lab is down
export const RestartMarkerSchema = z.object({
  opId: z.string(),
  runId: z.string(),
  reason: z.string(),
  wipe: RestartWipeSchema.optional(),
  startedAt: z.number(),
  logPath: z.string(),
  applies: RestartAppliesSchema.optional(),
  phase: RestartPhaseSchema.optional(),
  runnerPid: z.number().int().positive().optional(),
  exitCode: z.number().int().optional(),
  launcher: RestartLauncherKindSchema.optional(),
});
export type RestartMarker = z.infer<typeof RestartMarkerSchema>;

export interface RestartJob {
  slot: number;
  path: string;
  logPath: string;
  cwd: string;
}

export type RestartVerdict =
  | { state: 'running' }
  | { state: 'done'; exitCode: number | null; note: string; retire: boolean };

// $DEVENV_STATE survives stack-wipe-data/reset/purge (they only rm named subpaths), so a marker
// written before a wipe is still there to read after the stack comes back.
function stateFile(name: string): string | null {
  const state = process.env.DEVENV_STATE;
  return state ? join(state, name) : null;
}

export function restartMarkerPath(): string | null {
  return stateFile('lab-restart.json');
}

export function restartJobPath(): string | null {
  return stateFile('lab-restart.job');
}

export function restartLogPath(): string {
  return stateFile('lab-restart.log') ?? join(devenvRoot(), '.devenv', 'lab-restart.log');
}

export function writeRestartMarker(marker: RestartMarker): void {
  const path = restartMarkerPath();
  if (!path) return;
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(marker));
  renameSync(tmp, path);
}

export function readRestartMarker(): RestartMarker | null {
  const path = restartMarkerPath();
  if (!path) return null;
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const result = RestartMarkerSchema.safeParse(parsed);
  return result.success ? result.data : null;
}

/** Records a launcher's pid unless the runner recorded its own. A runner write racing this one loses
 *  only its `launcher` label: the fork's pid is the runner's, and its first phase lands 2s later. */
export function stampRunnerPid(runId: string, pid: number): void {
  const marker = readRestartMarker();
  if (marker?.runId !== runId || marker.runnerPid !== undefined) return;
  writeRestartMarker({ ...marker, runnerPid: pid });
}

export function clearRestartMarker(): void {
  const path = restartMarkerPath();
  if (path) rmSync(path, { force: true });
}

export function clearRestartJob(): void {
  const path = restartJobPath();
  if (path) rmSync(path, { force: true });
}

// not stack-registry-client.ts's private copy, which reads EPERM as dead
export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: the pid exists under another user, which is still a live process
    return isRecord(error) && error.code === 'EPERM';
  }
}

// the runner records its pid before anything that can block for long (it sources the job file and
// takes the registry lock first), so a marker still without one this long after the launch is dead
export const RUNNER_START_GRACE_MS = 2 * 60 * 1000;

/** Reads only what the runner recorded and a signal-0 probe — never signals the runner itself. */
export function restartVerdict(
  marker: RestartMarker,
  alive: (pid: number) => boolean = pidAlive,
  now: number = Date.now(),
): RestartVerdict {
  const phase = marker.phase ?? 'start';
  if (marker.exitCode === 0) return { state: 'done', exitCode: 0, note: 'stack restart completed', retire: true };
  // a non-zero exit stays reportable (restartState says failed) until the next restart supersedes it
  if (marker.exitCode !== undefined)
    return {
      state: 'done',
      exitCode: marker.exitCode,
      note: `stack restart failed in phase ${phase} (exit ${marker.exitCode}) — see ${marker.logPath}`,
      retire: false,
    };
  if (marker.runnerPid === undefined) {
    if (marker.phase !== undefined || now - marker.startedAt <= RUNNER_START_GRACE_MS) return { state: 'running' };
    return {
      state: 'done',
      exitCode: null,
      note: `stack restart runner never started: no pid was recorded within ${RUNNER_START_GRACE_MS / 1000}s of the launch — see ${marker.logPath}`,
      retire: true,
    };
  }
  if (alive(marker.runnerPid)) return { state: 'running' };
  return {
    state: 'done',
    exitCode: null,
    note: `stack restart runner died in phase ${phase} without recording an exit — see ${marker.logPath}`,
    retire: true,
  };
}

/** Records what the launch captured as applied. Callers invoke it only for a run they finalize passed:
 *  the recreate is detached, so this is the first point at which its classes are known to have landed. */
export function creditRestartApplies(marker: RestartMarker, log: Pick<Logger, 'warn'>): void {
  if (!marker.applies) return;
  try {
    writeSnapshot(marker.applies.classes, marker.applies.captured, marker.runId);
  } catch (error) {
    log.warn(`could not record what restart ${marker.runId} applied: ${getErrorMessage(error)}`);
  }
}

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
// bash refuses to assign these, so sourcing an export of one would print an error into the log
const SHELL_READONLY = new Set(['BASHOPTS', 'BASH_VERSINFO', 'EUID', 'PPID', 'SHELLOPTS', 'UID']);

const shQuote = (value: string): string => `'${value.replace(/'/g, `'\\''`)}'`;

/** A service manager starts the runner in its own bare environment, so the lab's (PATH, DEVENV_*)
 *  travels in this sourceable file: 0600, and the runner deletes it as soon as it has read it. */
export function writeRestartJob(opts: {
  runId: string;
  wipe: RestartWipe | undefined;
  slot: number;
  cwd: string;
  env: NodeJS.ProcessEnv;
}): RestartJob {
  const path = restartJobPath();
  const marker = restartMarkerPath();
  if (!path || !marker)
    throw new Error('DEVENV_STATE is unset — the restart runner would have no marker to report through');
  const logPath = restartLogPath();
  const vars = new Map<string, string>();
  for (const [name, value] of Object.entries(opts.env)) {
    if (value === undefined || !ENV_NAME.test(name) || SHELL_READONLY.has(name) || name.startsWith('LAB_RESTART_'))
      continue;
    vars.set(name, value);
  }
  vars.set('LAB_RESTART_MARKER', marker);
  vars.set('LAB_RESTART_RUN_ID', opts.runId);
  vars.set('LAB_RESTART_LOG', logPath);
  vars.set('LAB_RESTART_WIPE', opts.wipe ?? '');
  vars.set('LAB_RESTART_CWD', opts.cwd);
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  rmSync(tmp, { force: true });
  writeFileSync(tmp, [...vars].map(([name, value]) => `export ${name}=${shQuote(value)}\n`).join(''), { mode: 0o600 });
  renameSync(tmp, path);
  return { slot: opts.slot, path, logPath, cwd: opts.cwd };
}
