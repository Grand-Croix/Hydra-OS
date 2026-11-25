import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import {
  BaselineLayerIdSchema,
  LayerDiffSchema,
  PhaseStatusSchema,
  type ScenarioEvent,
  ScenarioEventSchema,
  type ScenarioLastResult,
  ScenarioLastResultSchema,
  type ScenarioPhase,
  ScenarioPhaseSchema,
  type ScenarioRun,
  ScenarioRunSchema,
  ScenarioRunStatusSchema,
  StepResultSchema,
} from '../../contract';
import { getDb } from '../../db/db';

export const ScenarioRunStateSchema = z.object({
  reviewDigest: z.string().nullable(),
  confirmHostExec: z.boolean(),
  allowDataLoss: z.boolean(),
  convergeDone: z.array(BaselineLayerIdSchema),
  phaseResults: z.array(
    z.object({
      phase: ScenarioPhaseSchema,
      status: PhaseStatusSchema,
      startedAt: z.number(),
      finishedAt: z.number().nullable(),
      detail: z.string().nullable(),
    }),
  ),
  steps: z.array(StepResultSchema),
  verifyDiffs: z.array(LayerDiffSchema),
  resolvedBaseline: z.record(z.unknown()),
  stopReason: z.string().nullable(),
  resetLaunched: z.boolean().default(false),
});
export type ScenarioRunState = z.infer<typeof ScenarioRunStateSchema>;

export const emptyRunState = (): ScenarioRunState => ({
  reviewDigest: null,
  confirmHostExec: false,
  allowDataLoss: false,
  convergeDone: [],
  phaseResults: [],
  steps: [],
  verifyDiffs: [],
  resolvedBaseline: {},
  stopReason: null,
  resetLaunched: false,
});

export interface ActiveBaselineRow {
  runId: string;
  bundleId: string;
  bundleVersion: string;
  loadedAt: number;
  snapshot: Record<string, unknown>;
}

const RowSchema = z.object({
  id: z.string(),
  bundle_id: z.string(),
  bundle_version: z.string(),
  digest: z.string(),
  mode: z.string(),
  reset_mode: z.string(),
  lease: z.string(),
  node_index: z.number().nullable(),
  phase: z.string(),
  status: z.string(),
  unverified: z.number(),
  params: z.string(),
  state: z.string(),
  ledger_run_ids: z.string(),
  started_at: z.number(),
  finished_at: z.number().nullable(),
});

const ActiveBaselineRowSchema = z.object({
  run_id: z.string(),
  bundle_id: z.string(),
  bundle_version: z.string(),
  loaded_at: z.number(),
  snapshot: z.string(),
});

const LastResultRowSchema = z.object({ bundle_id: z.string(), bundle_version: z.string(), status: z.string() });

function toRun(raw: unknown): { run: ScenarioRun; state: ScenarioRunState } {
  const r = RowSchema.parse(raw);
  return {
    run: ScenarioRunSchema.parse({
      id: r.id,
      bundleId: r.bundle_id,
      bundleVersion: r.bundle_version,
      digest: r.digest,
      mode: r.mode,
      reset: r.reset_mode,
      lease: r.lease,
      nodeIndex: r.node_index,
      phase: r.phase,
      status: r.status,
      unverified: r.unverified === 1,
      params: JSON.parse(r.params),
      ledgerRunIds: JSON.parse(r.ledger_run_ids),
      startedAt: r.started_at,
      finishedAt: r.finished_at,
    }),
    state: ScenarioRunStateSchema.parse(JSON.parse(r.state)),
  };
}

@Injectable()
export class ScenarioRunStore {
  insert(run: ScenarioRun, state: ScenarioRunState): void {
    getDb()
      .prepare(
        `INSERT INTO scenario_runs (id, bundle_id, bundle_version, digest, mode, reset_mode, lease, node_index, phase, status,
           unverified, params, state, ledger_run_ids, started_at, finished_at)
         VALUES (@id, @bundleId, @bundleVersion, @digest, @mode, @reset, @lease, @nodeIndex, @phase, @status,
           @unverified, @params, @state, @ledgerRunIds, @startedAt, @finishedAt)`,
      )
      .run({
        ...run,
        unverified: run.unverified ? 1 : 0,
        params: JSON.stringify(run.params),
        state: JSON.stringify(state),
        ledgerRunIds: JSON.stringify(run.ledgerRunIds),
      });
  }

  update(
    id: string,
    patch: Partial<Pick<ScenarioRun, 'phase' | 'status' | 'unverified' | 'finishedAt' | 'ledgerRunIds'>>,
    state?: ScenarioRunState,
  ): void {
    const cur = this.get(id);
    if (!cur) throw new Error(`unknown scenario run '${id}'`);
    const next = { ...cur.run, ...patch };
    getDb()
      .prepare(
        `UPDATE scenario_runs SET phase = ?, status = ?, unverified = ?, finished_at = ?, ledger_run_ids = ?, state = ? WHERE id = ?`,
      )
      .run(
        next.phase,
        next.status,
        next.unverified ? 1 : 0,
        next.finishedAt,
        JSON.stringify(next.ledgerRunIds),
        JSON.stringify(state ?? cur.state),
        id,
      );
  }

  get(id: string): { run: ScenarioRun; state: ScenarioRunState } | null {
    const raw = getDb().prepare('SELECT * FROM scenario_runs WHERE id = ?').get(id);
    return raw === undefined ? null : toRun(raw);
  }

  list(limit: number): ScenarioRun[] {
    return getDb()
      .prepare('SELECT * FROM scenario_runs ORDER BY started_at DESC LIMIT ?')
      .all(limit)
      .map((raw) => toRun(raw).run);
  }

  running(): { run: ScenarioRun; state: ScenarioRunState }[] {
    return getDb()
      .prepare("SELECT * FROM scenario_runs WHERE status IN ('running', 'stopped') ORDER BY started_at")
      .all()
      .map(toRun);
  }

  addEvent(id: string, phase: ScenarioPhase, level: ScenarioEvent['level'], message: string): ScenarioEvent {
    const ts = Date.now();
    const info = getDb()
      .prepare('INSERT INTO scenario_events (run_id, ts, phase, level, message) VALUES (?, ?, ?, ?, ?)')
      .run(id, ts, phase, level, message);
    return { id: Number(info.lastInsertRowid), runId: id, timestamp: ts, phase, level, message };
  }

  events(id: string): ScenarioEvent[] {
    return getDb()
      .prepare(
        'SELECT id, run_id AS runId, ts AS timestamp, phase, level, message FROM scenario_events WHERE run_id = ? ORDER BY id',
      )
      .all(id)
      .map((row) => ScenarioEventSchema.parse(row));
  }

  activeBaseline(): ActiveBaselineRow | null {
    const raw = getDb().prepare('SELECT * FROM scenario_active_baseline WHERE id = 1').get();
    if (raw === undefined) return null;
    const r = ActiveBaselineRowSchema.parse(raw);
    return {
      runId: r.run_id,
      bundleId: r.bundle_id,
      bundleVersion: r.bundle_version,
      loadedAt: r.loaded_at,
      snapshot: z.record(z.unknown()).parse(JSON.parse(r.snapshot)),
    };
  }

  // a load over an active baseline keeps the stored snapshot, so unload returns to the oldest one
  setActiveBaseline(row: ActiveBaselineRow): void {
    getDb()
      .prepare(
        `INSERT INTO scenario_active_baseline (id, run_id, bundle_id, bundle_version, loaded_at, snapshot)
         VALUES (1, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET run_id = excluded.run_id, bundle_id = excluded.bundle_id,
           bundle_version = excluded.bundle_version, loaded_at = excluded.loaded_at`,
      )
      .run(row.runId, row.bundleId, row.bundleVersion, row.loadedAt, JSON.stringify(row.snapshot));
  }

  clearActiveBaseline(): void {
    getDb().prepare('DELETE FROM scenario_active_baseline').run();
  }

  /** Keyed `<bundle id>@<version>`: a result of one version says nothing about another. */
  lastResults(): Map<string, ScenarioLastResult> {
    const rows = getDb()
      .prepare(
        `SELECT bundle_id, bundle_version, status FROM scenario_runs r
         WHERE finished_at IS NOT NULL AND started_at = (SELECT MAX(started_at) FROM scenario_runs s
           WHERE s.bundle_id = r.bundle_id AND s.bundle_version = r.bundle_version AND s.finished_at IS NOT NULL)`,
      )
      .all();
    const out = new Map<string, ScenarioLastResult>();
    for (const raw of rows) {
      const r = LastResultRowSchema.parse(raw);
      const status = ScenarioRunStatusSchema.parse(r.status);
      const result = ScenarioLastResultSchema.safeParse(status);
      out.set(`${r.bundle_id}@${r.bundle_version}`, result.success ? result.data : 'failed');
    }
    return out;
  }
}
