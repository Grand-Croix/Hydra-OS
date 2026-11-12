import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

import { RESTART_STALE_AFTER_MS, type RestartState } from '@repo/local-lab-contract';
import { getErrorMessage } from '@repo/utils';
import { RunLedgerService } from '../ledger/run-ledger.service';
import { STACK_SLOT } from '../ports';
import type { RunState } from '../runner/runner.service';
import { RunnerService } from '../runner/runner.service';
import { SudoService } from '../sudo/sudo.service';
import { devenvRoot } from './paths';
import { RESTART_LAUNCHER, type RestartLauncher } from './restart-launcher';
import {
  clearRestartJob,
  clearRestartMarker,
  creditRestartApplies,
  readRestartMarker,
  restartLogPath,
  restartVerdict,
  stampRunnerPid,
  writeRestartJob,
  writeRestartMarker,
  type RestartApplies,
  type RestartMarker,
  type RestartVerdict,
  type RestartWipe,
} from './restart-marker';

const execFileP = promisify(execFile);

// server-only: the 6h floor has no consumer, unlike the stale bound the client must also apply
const ABANDON_AFTER_MS = 6 * 60 * 60 * 1000;
const SWEEP_INTERVAL_MS = 15_000;

/** One discriminant, pure and testable: a non-zero runner exit — or a runner that died without one —
 *  is `failed`, never something a consumer's `if (!pending) return` can swallow. A clean exit is `idle`. */
export function restartStatus(verdict: RestartVerdict, ageMs: number): RestartState['status'] {
  if (verdict.state === 'done') return verdict.exitCode === 0 ? 'idle' : 'failed';
  return ageMs > RESTART_STALE_AFTER_MS ? 'stale' : 'pending';
}

function abandonVerdict(marker: RestartMarker): Extract<RestartVerdict, { state: 'done' }> {
  const hours = ABANDON_AFTER_MS / (60 * 60 * 1000);
  // 'start' is restartVerdict's label for a runner that has not entered its first phase
  return {
    state: 'done',
    exitCode: null,
    note: `abandoning a stack restart still running after ${hours}h in phase ${marker.phase ?? 'start'} — see ${marker.logPath}`,
    retire: true,
  };
}

export interface RestartOpts {
  reason: string;
  wipe?: RestartWipe;
  /** Credited only when the run finalizes passed, by whichever lab process finalizes it. */
  applies?: RestartApplies;
  /** Called when the runner never got off the ground, so a caller's own retry latch can re-arm. */
  onLaunchFailure?: () => void;
}

@Injectable()
export class StackRestartService implements OnApplicationBootstrap {
  private readonly log = new Logger(StackRestartService.name);
  private readonly devenvRoot = devenvRoot();

  private restartInFlight = false;
  private sweeper?: NodeJS.Timeout;
  private settledFailureRunId: string | null = null;

  constructor(
    private readonly sudo: SudoService,
    private readonly runner: RunnerService,
    @Inject(RESTART_LAUNCHER) private readonly launcher: RestartLauncher,
    @Inject(RunLedgerService) private readonly ledger: Pick<RunLedgerService, 'finalizeFromMarker'>,
  ) {}

  onApplicationBootstrap(): void {
    this.sweepMarker();
    this.sweeper = setInterval(() => this.sweepMarker(), SWEEP_INTERVAL_MS);
    this.sweeper.unref?.();
  }

  async restartStackDetached(run: RunState, opts: RestartOpts): Promise<void> {
    if (this.restartInFlight || this.runnerInFlight()) {
      this.refuse(run, 'a full stack restart is already in flight — ignoring the duplicate request');
      return;
    }
    this.restartInFlight = true;

    const pf = await this.sudo.preflight();
    if (!pf.ok) {
      this.restartInFlight = false;
      this.refuse(run, `pre-flight failed: ${pf.reason}`);
      return;
    }

    if (opts.wipe === 'stack-reset' || opts.wipe === 'stack-purge') {
      const siblings = await this.liveSiblingSockets();
      if (siblings.length > 0) {
        this.restartInFlight = false;
        this.refuse(
          run,
          `another checkout's stack is live (${siblings.join(', ')}) — ${opts.wipe} deletes host-global caches it is using. Stop it (task down in that checkout) and retry.`,
        );
        return;
      }
    }

    // cancelRun force-finalizes runs it cannot signal — never detach behind a cancelled run.
    if (run.status !== 'running') {
      this.restartInFlight = false;
      return;
    }

    const logFile = restartLogPath();
    const what = opts.wipe ? `${opts.wipe}, then stack-up` : 'stack-down, then stack-up';
    this.log.warn(`${opts.reason} — recreating the stack (${what}). Progress: ${logFile}`);
    this.runner.emit(
      run,
      `${opts.reason} — recreating the stack (${what}). Progress: ${logFile}. ` +
        `the control-center API is going down now; the UI reconnects when the stack is back.\n`,
    );
    try {
      writeRestartMarker({
        opId: run.opId,
        runId: run.runId,
        reason: opts.reason,
        wipe: opts.wipe,
        startedAt: Date.now(),
        logPath: logFile,
        applies: opts.applies,
      });
      mkdirSync(dirname(logFile), { recursive: true });
      const job = writeRestartJob({
        runId: run.runId,
        wipe: opts.wipe,
        slot: STACK_SLOT,
        cwd: this.devenvRoot,
        env: process.env,
      });
      const { launcher, pid } = await this.launcher.launch(job);
      const started = `restart runner started via ${launcher}${pid === null ? '' : ` (pid ${pid})`}`;
      this.log.log(started);
      this.runner.emit(run, `${started}\n`);
      if (pid !== null) this.stampPid(run.runId, pid);
    } catch (e) {
      this.restartInFlight = false;
      clearRestartMarker();
      clearRestartJob();
      opts.onLaunchFailure?.();
      const msg = getErrorMessage(e);
      this.log.error(`failed to launch the full stack restart: ${msg}`);
      this.runner.emit(run, `failed to launch the full stack restart: ${msg}\n`);
      this.runner.finalize(run, 1);
    }
  }

  restartState(): RestartState {
    const marker = readRestartMarker();
    if (!marker) return { status: 'idle' };
    const status = restartStatus(restartVerdict(marker), Date.now() - marker.startedAt);
    if (status === 'idle') return { status };
    return {
      status,
      reason: marker.reason,
      opId: marker.opId,
      runId: marker.runId,
      startedAt: marker.startedAt,
      logPath: marker.logPath,
    };
  }

  /** The runner is already running here, so a failed stamp must not reach the launch-failure path. */
  private stampPid(runId: string, pid: number): void {
    try {
      stampRunnerPid(runId, pid);
    } catch (error) {
      this.log.warn(`could not record restart runner pid ${pid}: ${getErrorMessage(error)}`);
    }
  }

  private refuse(run: RunState, reason: string): void {
    this.log.warn(reason);
    this.runner.emit(run, `${reason}\n`);
    this.runner.finalize(run, 1);
  }

  /** A runner a previous lab process launched is known only to the marker, and a second launch would
   *  replace its service-manager job mid-chain. */
  private runnerInFlight(): boolean {
    const marker = readRestartMarker();
    if (!marker || Date.now() - marker.startedAt > ABANDON_AFTER_MS) return false;
    return restartVerdict(marker).state === 'running';
  }

  /** Retires the marker only on positive evidence the runner is gone; a healthy read is NOT evidence —
   *  the runner sleeps 2s before teardown, so a tick in that window would release the latch mid-wipe. */
  private sweepMarker(): void {
    const marker = readRestartMarker();
    if (!marker) return;
    const verdict = restartVerdict(marker);
    if (verdict.state === 'running') {
      // a runner still alive this long; the floor is generous because a
      // cold purge legitimately rebuilds for a long time
      if (Date.now() - marker.startedAt <= ABANDON_AFTER_MS) return;
      const abandoned = abandonVerdict(marker);
      this.settleRun(marker, abandoned);
      this.retire(abandoned.note);
      return;
    }
    this.restartInFlight = false;
    if (verdict.retire) {
      this.settleRun(marker, verdict);
      this.retire(verdict.note);
      return;
    }
    if (this.settledFailureRunId === marker.runId) return;
    this.settledFailureRunId = marker.runId;
    this.settleRun(marker, verdict);
    this.log.warn(verdict.note);
  }

  /** The launch leaves its run running: in memory only if this lab survived its own restart, otherwise
   *  a ledger row the runner's verdict finishes. */
  private settleRun(marker: RestartMarker, verdict: Extract<RestartVerdict, { state: 'done' }>): void {
    const run = this.runner.getRun(marker.runId);
    if (run?.status !== 'running') {
      this.ledger.finalizeFromMarker(marker, verdict);
      return;
    }
    if (verdict.exitCode === 0) creditRestartApplies(marker, this.log);
    this.runner.emit(run, `${verdict.note}\n`);
    this.runner.finalize(run, verdict.exitCode);
  }

  private retire(message: string): void {
    clearRestartMarker();
    this.restartInFlight = false;
    this.settledFailureRunId = null;
    this.log.log(message);
  }

  /** Same socket-glob shape as stack-down-others: sibling runtimes are $DEVENV_RUNTIME's siblings, and
   *  our own socket is skipped by path AND by inode (it can be reached under either name). */
  private async liveSiblingSockets(): Promise<string[]> {
    const runtime = process.env.DEVENV_RUNTIME;
    if (!runtime) return [];
    const self = process.env.PC_SOCKET_PATH || join(runtime, 'pc.sock');
    const parent = dirname(runtime);
    let entries: string[];
    try {
      entries = readdirSync(parent).filter((e) => e.startsWith('devenv-'));
    } catch (error) {
      this.log.debug(`sibling scan failed: ${getErrorMessage(error)}`);
      return [];
    }
    const live: string[] = [];
    for (const entry of entries) {
      const sock = join(parent, entry, 'pc.sock');
      if (sock === self || !existsSync(sock) || sameFile(sock, self)) continue;
      if (await this.socketAnswers(sock)) live.push(sock);
    }
    return live;
  }

  private async socketAnswers(sock: string): Promise<boolean> {
    const bin = process.env.PROCESS_COMPOSE_BIN || 'process-compose';
    try {
      await execFileP(bin, ['-U', '-u', sock, 'process', 'list', '-o', 'json'], { timeout: 10_000 });
      return true;
    } catch {
      return false;
    }
  }
}

function sameFile(a: string, b: string): boolean {
  try {
    const sa = statSync(a);
    const sb = statSync(b);
    return sa.ino === sb.ino && sa.dev === sb.dev;
  } catch {
    return false;
  }
}
