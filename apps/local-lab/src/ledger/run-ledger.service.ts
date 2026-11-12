import { Injectable, Logger } from '@nestjs/common';

import { getErrorMessage } from '@repo/utils';
import { currentOrigin, originColumns } from '../common/lab-context';
import type { RunRow } from '../db/db';
import type { RunSink } from '../runner/run-sink';
import type { RunState } from '../runner/runner.service';
import {
  clearRestartMarker,
  creditRestartApplies,
  readRestartMarker,
  restartVerdict,
  type RestartMarker,
  type RestartVerdict,
} from '../services/restart-marker';
import { killOrphanRun } from './orphan-kill';
import { RunLogStore } from './run-log-store';
import { RunStore } from './run-store';

type RestartDone = Extract<RestartVerdict, { state: 'done' }>;

const CUT_SHORT_NOTE =
  'the control center restarted during this apply: applied; verification did not run — Apply again to verify';

@Injectable()
export class RunLedgerService implements RunSink {
  private readonly log = new Logger(RunLedgerService.name);

  constructor(
    private readonly runs: RunStore,
    private readonly logs: RunLogStore,
  ) {}

  /** A restart's run is finalized from its runner's marker (kept while the runner lives), an apply
   *  stamped expectsRestart was cut short, and anything else still `running` is orphaned. */
  reconcileOnBoot(): number {
    try {
      const { rows, skipped } = this.runs.running();
      const finishedAt = Date.now();
      const { settled, kept } = this.settleKnownRestarts(rows, finishedAt);
      // raw sql over every running row, parsed or not, so a row this build cannot read still lands
      // terminal — only its pid goes unsignalled
      const failed = this.runs.failRunning(finishedAt, kept);
      if (skipped > 0) this.log.warn(`orphan reconcile: ${skipped} unreadable run row(s) skipped — no pid signalled`);
      for (const row of rows) {
        if (settled.has(row.run_id) || row.run_id === kept) continue;
        const bytes = this.logs.size(row.run_id);
        if (bytes > 0) this.runs.setLogBytes(row.run_id, bytes);
        killOrphanRun(
          {
            runId: row.run_id,
            section: row.section,
            opId: row.op_id,
            pid: row.pid,
            startedAt: row.started_at,
          },
          this.log,
          finishedAt,
        );
      }
      if (failed > 0)
        this.log.warn(`orphan reconcile: ${failed} run(s) left running by the previous process -> orphaned`);
      return failed;
    } catch (error) {
      this.log.warn(`orphan reconcile failed: ${getErrorMessage(error)}`);
      return 0;
    }
  }

  /** Finishes the run a restart marker names from what its runner recorded. False when no running row
   *  is left to finish — the lab that launched it survived and finalized it, or an earlier pass did. */
  finalizeFromMarker(marker: RestartMarker, verdict: RestartDone, finishedAt: number = Date.now()): boolean {
    if (this.runs.get(marker.runId)?.status !== 'running') return false;
    const passed = verdict.exitCode === 0;
    this.finishWithNote(marker.runId, passed ? 'passed' : 'failed', verdict.exitCode, verdict.note, finishedAt);
    if (passed) creditRestartApplies(marker, this.log);
    return true;
  }

  private settleKnownRestarts(rows: RunRow[], finishedAt: number): { settled: Set<string>; kept: string | null } {
    const settled = new Set<string>();
    let kept: string | null = null;
    const marker = readRestartMarker();
    if (marker) {
      const verdict = restartVerdict(marker);
      if (verdict.state === 'running') kept = marker.runId;
      else {
        if (this.finalizeFromMarker(marker, verdict, finishedAt)) settled.add(marker.runId);
        // this lab is serving, so the stack the runner recreated is up: nothing is left to wait on
        if (verdict.retire) clearRestartMarker();
      }
    }
    const expecting = this.runs.runningExpectingRestart();
    for (const row of rows) {
      if (!expecting.has(row.run_id) || settled.has(row.run_id) || row.run_id === kept) continue;
      this.finishWithNote(row.run_id, 'failed', null, CUT_SHORT_NOTE, finishedAt);
      settled.add(row.run_id);
    }
    return { settled, kept };
  }

  /** The note goes to the log before the row turns terminal, and the bytes the dead process wrote
   *  count toward the row along with it. */
  private finishWithNote(
    runId: string,
    status: 'passed' | 'failed',
    exitCode: number | null,
    note: string,
    finishedAt: number,
  ): void {
    const before = this.logs.size(runId);
    this.logs.append(runId, `\r\n${note}\r\n`);
    const accounting = this.logs.finish(runId);
    this.runs.finish(runId, {
      status,
      exit_code: exitCode,
      finished_at: finishedAt,
      log_bytes: before + accounting.bytes,
      log_truncated: Number(accounting.truncated),
    });
  }

  /** The operator purge: row, events and log go together, or the ledger keeps history the operator
   *  asked to be rid of. A running run is pinned by the delete itself. */
  forget(runId: string): boolean {
    const deleted = this.runs.remove(runId);
    if (deleted) this.logs.remove(runId);
    return deleted;
  }

  onCreate(run: RunState): void {
    this.runs.insert({
      run_id: run.runId,
      section: run.section,
      op_id: run.opId,
      label: run.label,
      status: run.status,
      node_index: run.nodeIndex ?? null,
      started_at: run.startedAt,
      finished_at: null,
      exit_code: null,
      pid: run.childPid ?? null,
      ...originColumns(currentOrigin()),
    });
  }

  onSpawn(run: RunState): void {
    this.runs.setPid(run.runId, run.childPid ?? null);
  }

  onOutput(run: RunState, chunk: string): void {
    this.logs.append(run.runId, chunk);
  }

  onExpectRestart(run: RunState): void {
    this.runs.setExpectsRestart(run.runId);
  }

  onFinalize(run: RunState): void {
    const accounting = this.logs.finish(run.runId);
    this.runs.finish(run.runId, {
      status: run.status,
      exit_code: run.exitCode,
      finished_at: Date.now(),
      log_bytes: accounting.bytes,
      log_truncated: Number(accounting.truncated),
    });
  }
}
