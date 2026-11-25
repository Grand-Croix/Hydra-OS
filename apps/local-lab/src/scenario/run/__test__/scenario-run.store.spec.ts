import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';

import type { ScenarioRun } from '../../../contract';
import { closeDb, getDb } from '../../../db/db';
import { emptyRunState, ScenarioRunStore } from '../scenario-run.store';

const run = (id: string, extra: Partial<ScenarioRun> = {}): ScenarioRun => ({
  id,
  bundleId: 'lifecycle-quick',
  bundleVersion: '1.0.0',
  digest: 'a'.repeat(64),
  mode: 'full',
  reset: 'soft',
  lease: 'node',
  nodeIndex: 0,
  phase: 'preflight',
  status: 'running',
  unverified: false,
  params: {},
  ledgerRunIds: [],
  startedAt: 1,
  finishedAt: null,
  ...extra,
});

describe('ScenarioRunStore', () => {
  let stateDir: string;
  beforeEach(() => {
    stateDir = mkdtempSync(join(tmpdir(), 'lab-'));
    vi.stubEnv('LOCAL_STATE', stateDir);
  });
  afterEach(() => {
    closeDb();
    vi.unstubAllEnvs();
    rmSync(stateDir, { recursive: true, force: true });
  });

  it('round-trips a run, its state and its events', () => {
    const store = new ScenarioRunStore();
    store.insert(run('r1'), emptyRunState());
    store.update('r1', { phase: 'steps', ledgerRunIds: ['l1'] }, { ...emptyRunState(), convergeDone: ['knobs'] });
    store.addEvent('r1', 'steps', 'info', 'step1 passed');
    expect(store.get('r1')?.run).toMatchObject({ phase: 'steps', ledgerRunIds: ['l1'] });
    expect(store.get('r1')?.state.convergeDone).toEqual(['knobs']);
    expect(store.events('r1').map((e) => e.message)).toEqual(['step1 passed']);
    expect(store.running().map((r) => r.run.id)).toEqual(['r1']);
  });

  it('keeps the oldest snapshot when a second bundle loads over the first', () => {
    const store = new ScenarioRunStore();
    store.setActiveBaseline({
      runId: 'a',
      bundleId: 'one',
      bundleVersion: '1.0.0',
      loadedAt: 1,
      snapshot: { knobs: { set: { x: null } } },
    });
    store.setActiveBaseline({
      runId: 'b',
      bundleId: 'two',
      bundleVersion: '1.0.0',
      loadedAt: 2,
      snapshot: { knobs: { set: { x: 'mine' } } },
    });
    expect(store.activeBaseline()).toMatchObject({ runId: 'b', bundleId: 'two', snapshot: { knobs: { set: { x: null } } } });
    store.clearActiveBaseline();
    expect(store.activeBaseline()).toBeNull();
  });

  it('reports the last result of each bundle', () => {
    const store = new ScenarioRunStore();
    store.insert(run('a', { status: 'failed', finishedAt: 2 }), emptyRunState());
    store.insert(run('b', { status: 'passed', finishedAt: 3, startedAt: 2 }), emptyRunState());
    expect(store.lastResults().get('lifecycle-quick@1.0.0')).toBe('passed');
  });

  it('reports a cancelled run as cancelled', () => {
    const store = new ScenarioRunStore();
    store.insert(run('a', { status: 'cancelled', finishedAt: 2 }), emptyRunState());
    expect(store.lastResults().get('lifecycle-quick@1.0.0')).toBe('cancelled');
  });

  it('rejects a finished run whose stored status is not a run status', () => {
    const store = new ScenarioRunStore();
    store.insert(run('a', { status: 'passed', finishedAt: 2 }), emptyRunState());
    getDb().prepare("UPDATE scenario_runs SET status = 'aborted' WHERE id = 'a'").run();
    expect(() => store.lastResults()).toThrow(ZodError);
    expect(() => store.lastResults()).toThrow(/Invalid enum value.*received 'aborted'/);
  });

  it.each<ScenarioRun['status']>(['running', 'stopped'])('reports a finished run whose stored status is %s as failed', (status) => {
    const store = new ScenarioRunStore();
    store.insert(run('a', { status, finishedAt: 2 }), emptyRunState());
    expect(store.lastResults().get('lifecycle-quick@1.0.0')).toBe('failed');
  });

  it('keeps the last result of each version of a bundle apart', () => {
    const store = new ScenarioRunStore();
    store.insert(run('old', { status: 'passed', finishedAt: 2 }), emptyRunState());
    store.insert(run('new', { bundleVersion: '1.0.1', status: 'failed', startedAt: 2, finishedAt: 3 }), emptyRunState());
    const last = store.lastResults();
    expect(last.get('lifecycle-quick@1.0.0')).toBe('passed');
    expect(last.get('lifecycle-quick@1.0.1')).toBe('failed');
  });
});
