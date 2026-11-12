import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { APPLY_SATISFIES } from '@repo/local-lab-contract';
import { closeDb, getRunRow, insertRunRow, type RunInsert } from '../../db/db';
import { pendingClasses, readSnapshot } from '../../services/applied-snapshot';
import type { RestartMarker } from '../../services/restart-marker';
import { bootRunLedger } from '../ledger-boot';
import { RunLedgerService } from '../run-ledger.service';
import { RunLogStore } from '../run-log-store';
import { RunRetentionService } from '../run-retention.service';
import { RunStore } from '../run-store';
import { StateDirLock } from '../state-dir-lock';

function stubs(reconcile: () => number = () => 0, acquired = true) {
  const order: string[] = [];
  const lock = {
    acquire: vi.fn(() => {
      order.push('acquire');
      return acquired;
    }),
  };
  const ledger = {
    reconcileOnBoot: vi.fn(() => {
      order.push('reconcile');
      return reconcile();
    }),
  };
  const retention = {
    start: vi.fn(() => {
      order.push('start');
    }),
  };
  return { order, lock, ledger, retention };
}

function boot(deps: ReturnType<typeof stubs>): void {
  bootRunLedger(
    deps.lock as unknown as StateDirLock,
    deps.ledger as unknown as RunLedgerService,
    deps.retention as unknown as RunRetentionService,
  );
}

describe('bootRunLedger', () => {
  it('reconciles behind the state-dir lock, before the first retention sweep', () => {
    const deps = stubs();

    boot(deps);

    expect(deps.order).toEqual(['acquire', 'reconcile', 'start']);
  });

  it('skips the reconcile but still starts retention when the lock is lost', () => {
    const deps = stubs(() => 0, false);

    boot(deps);

    expect(deps.ledger.reconcileOnBoot).not.toHaveBeenCalled();
    expect(deps.order).toEqual(['acquire', 'start']);
  });

  it('still starts retention when the reconcile throws, without propagating', () => {
    const deps = stubs(() => {
      throw new Error('database is locked');
    });

    expect(() => boot(deps)).not.toThrow();

    expect(deps.retention.start).toHaveBeenCalledTimes(1);
  });
});

describe('lab bootstrap ordering', () => {
  const main = readFileSync(join(process.cwd(), 'src', 'main.ts'), 'utf8');

  it('boots the ledger only after the port bind has resolved', () => {
    const bind = main.indexOf('await app.listen(');
    const ledgerBoot = main.indexOf('bootRunLedger(app.get(');

    expect(bind).toBeGreaterThan(-1);
    expect(ledgerBoot).toBeGreaterThan(bind);
  });

  it('hands the boot the state-dir lock it gates the reconcile on', () => {
    expect(main).toContain('bootRunLedger(app.get(StateDirLock)');
  });

  it('leaves the reconcile out of every nest lifecycle hook', () => {
    expect(main).not.toContain('reconcileOnBoot');
    expect(readFileSync(join(process.cwd(), 'src', 'ledger', 'run-ledger.service.ts'), 'utf8')).not.toContain(
      'onModuleInit',
    );
  });
});

describe('RunLedgerService.reconcileOnBoot — the restart marker and expectsRestart', () => {
  const DEAD_PID = 2_147_483_646;
  let stateDir: string;
  let logs: RunLogStore;
  let store: RunStore;
  let ledger: RunLedgerService;

  const seedRun = (over: Partial<RunInsert>): void =>
    insertRunRow({
      run_id: 'restart-1',
      section: 'stack',
      op_id: 'redeploy',
      label: 'redeploy',
      status: 'running',
      node_index: null,
      started_at: Date.now() - 60_000,
      finished_at: null,
      exit_code: null,
      pid: null,
      origin_ip: null,
      origin_loopback: null,
      origin_token: null,
      ...over,
    });

  const markerPath = (): string => join(stateDir, 'lab-restart.json');
  const writeMarker = (over: Partial<RestartMarker>): void =>
    writeFileSync(
      markerPath(),
      JSON.stringify({
        opId: 'redeploy',
        runId: 'restart-1',
        reason: 'rebind-recreate pending',
        startedAt: Date.now() - 60_000,
        logPath: '/state/lab-restart.log',
        ...over,
      }),
    );

  const logOf = async (runId: string): Promise<string> => {
    await logs.onApplicationShutdown();
    return logs.read(runId) ?? '';
  };

  beforeEach(() => {
    stateDir = mkdtempSync(join(tmpdir(), 'lab-ledger-boot-'));
    vi.stubEnv('LOCAL_STATE', stateDir);
    vi.stubEnv('DEVENV_STATE', stateDir);
    logs = new RunLogStore();
    store = new RunStore();
    ledger = new RunLedgerService(store, logs);
  });

  afterEach(() => {
    closeDb();
    vi.unstubAllEnvs();
    rmSync(stateDir, { recursive: true, force: true });
  });

  it('passes the restart run its runner finished with exit 0 and retires the marker', () => {
    seedRun({});
    writeMarker({ runnerPid: DEAD_PID, phase: 'reconcile', exitCode: 0 });

    expect(ledger.reconcileOnBoot()).toBe(0);

    expect(getRunRow('restart-1')).toMatchObject({ status: 'passed', exit_code: 0 });
    expect(existsSync(markerPath())).toBe(false);
  });

  const applies = { classes: APPLY_SATISFIES['rebind-recreate'], captured: { 'fleet.zones.edge.index': '2' } };

  it('credits the classes the launch captured once the boot passes the restart run', () => {
    seedRun({});
    writeMarker({ runnerPid: DEAD_PID, phase: 'reconcile', exitCode: 0, applies });

    ledger.reconcileOnBoot();

    const snapshot = readSnapshot();
    expect(snapshot?.byClass['zone-seed']?.runId).toBe('restart-1');
    expect(snapshot?.byClass['rebind-recreate']?.runId).toBe('restart-1');
    expect(pendingClasses(applies.captured, snapshot)).not.toContain('zone-seed');
  });

  it.each([
    ['a non-zero runner exit', { runnerPid: DEAD_PID, phase: 'up' as const, exitCode: 3 }],
    ['a dead runner', { runnerPid: DEAD_PID, phase: 'down' as const }],
  ])('credits nothing after %s', (_what, over) => {
    seedRun({});
    writeMarker({ ...over, applies });

    ledger.reconcileOnBoot();

    expect(getRunRow('restart-1')?.status).toBe('failed');
    expect(readSnapshot()).toBeNull();
  });

  it('credits nothing for a restart run it does not finalize', () => {
    seedRun({ status: 'cancelled', finished_at: Date.now(), exit_code: null });
    writeMarker({ runnerPid: DEAD_PID, phase: 'reconcile', exitCode: 0, applies });

    ledger.reconcileOnBoot();

    expect(readSnapshot()).toBeNull();
  });

  it('fails the restart run a dead runner left in phase down, naming the phase', async () => {
    seedRun({});
    writeMarker({ runnerPid: DEAD_PID, phase: 'down' });

    ledger.reconcileOnBoot();

    expect(getRunRow('restart-1')).toMatchObject({ status: 'failed', exit_code: null });
    expect(await logOf('restart-1')).toContain('died in phase down');
    expect(getRunRow('restart-1')?.log_bytes).toBeGreaterThan(0);
    expect(existsSync(markerPath())).toBe(false);
  });

  it('keeps a non-zero runner exit reportable on the marker while failing its run', async () => {
    seedRun({});
    writeMarker({ runnerPid: DEAD_PID, phase: 'wipe', exitCode: 2 });

    ledger.reconcileOnBoot();

    expect(getRunRow('restart-1')).toMatchObject({ status: 'failed', exit_code: 2 });
    expect(await logOf('restart-1')).toContain('failed in phase wipe');
    expect(existsSync(markerPath())).toBe(true);
  });

  it('leaves the restart run running while its runner is alive, and orphans the rest', () => {
    seedRun({});
    seedRun({ run_id: 'other-1', op_id: 'reconcile', label: 'reconcile' });
    writeMarker({ runnerPid: process.pid, phase: 'up' });

    expect(ledger.reconcileOnBoot()).toBe(1);

    expect(getRunRow('restart-1')?.status).toBe('running');
    expect(getRunRow('other-1')?.status).toBe('orphaned');
    expect(existsSync(markerPath())).toBe(true);
  });

  it('fails an apply stamped expectsRestart as cut short instead of orphaning it', async () => {
    seedRun({ run_id: 'apply-1', op_id: 'reload-hub', label: 'reload-hub' });
    store.setExpectsRestart('apply-1');

    expect(ledger.reconcileOnBoot()).toBe(0);

    expect(getRunRow('apply-1')).toMatchObject({ status: 'failed', exit_code: null });
    expect(await logOf('apply-1')).toContain('verification did not run');
  });

  it('tells the operator to apply again after a cut-short apply', async () => {
    seedRun({ run_id: 'apply-1', op_id: 'reload-hub', label: 'reload-hub' });
    store.setExpectsRestart('apply-1');

    ledger.reconcileOnBoot();

    expect(await logOf('apply-1')).toContain('Apply again to verify');
    expect(getRunRow('apply-1')).toMatchObject({ status: 'failed', exit_code: null });
  });

  it('still orphans a running row that neither the marker nor a stamp explains', () => {
    seedRun({ run_id: 'plain-1' });
    writeMarker({ runId: 'someone-else', runnerPid: DEAD_PID, phase: 'reconcile', exitCode: 0 });

    expect(ledger.reconcileOnBoot()).toBe(1);

    expect(getRunRow('plain-1')?.status).toBe('orphaned');
  });

  it('finalizes from the marker only a row that is still running', () => {
    seedRun({ status: 'passed', finished_at: Date.now(), exit_code: 0 });

    const finished = ledger.finalizeFromMarker(
      {
        opId: 'redeploy',
        runId: 'restart-1',
        reason: 'r',
        startedAt: 1,
        logPath: '/log',
        exitCode: 3,
      },
      { state: 'done', exitCode: 3, note: 'n', retire: false },
    );

    expect(finished).toBe(false);
    expect(getRunRow('restart-1')).toMatchObject({ status: 'passed', exit_code: 0 });
  });
});
