import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { bmDeviceUuid, hubApiFetch, hubApiSignIn } from '../../common/hub-client';
import type { FleetVerifyReport, LifecycleJobPage, LifecycleJobRow, Machine } from '../../contract';
import { RunnerService, type RunState } from '../../runner/runner.service';
import { FleetResetService } from '../fleet-reset.service';
import { resolveRoster, type RosterNode } from '../fleet-roster';

vi.mock('../../common/sleep', () => ({ sleep: () => Promise.resolve() }));
vi.mock('../../common/hub-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../common/hub-client')>();
  return { ...actual, hubApiSignIn: vi.fn(() => Promise.resolve(new Map())), hubApiFetch: vi.fn() };
});

const VM_ROSTER = resolveRoster({
  vmNodes: () => [
    { name: 'cpu-1', seed: 'server', data_mac: '52:54:00:da:00:01' },
    { name: 'cpu-2', seed: 'server', data_mac: '52:54:00:da:00:02' },
  ],
  baremetalNodes: () => [],
});
const DORMANT_ROSTER = resolveRoster({
  vmNodes: () => [
    { name: 'cpu-1', seed: 'server', data_mac: '52:54:00:da:00:01' },
    { name: 'disc-1', seed: 'none', data_mac: '52:54:00:da:00:02' },
  ],
  baremetalNodes: () => [],
});
const BM_ROSTER = resolveRoster({
  vmNodes: () => [],
  baremetalNodes: () => [
    {
      name: 'metal-1',
      bmc_ip: '10.10.0.5',
      bmc_mac: 'aa:bb:cc:dd:ee:01',
      pxe_mac: '00:00:5e:00:53:b1',
      arch: null,
      system_id: null,
    },
  ],
});

type JobOverrides = Partial<LifecycleJobRow> & Pick<LifecycleJobRow, 'id' | 'phase' | 'createdAtMs'>;

function job(overrides: JobOverrides): LifecycleJobRow {
  return {
    jobType: 'InventoryCollection',
    deviceId: null,
    deploymentId: null,
    source: 'manual',
    performedBy: null,
    error: null,
    scheduledAtMs: null,
    phoneHomeDeadlineMs: null,
    linkedJobId: null,
    updatedAtMs: overrides.createdAtMs,
    latestStep: null,
    ...overrides,
  };
}

function page(rows: LifecycleJobRow[]): LifecycleJobPage {
  return { rows, skipped: 0, readError: null, counts: [], countsReadError: null };
}

function scriptPages(...ticks: Array<(now: number) => LifecycleJobRow[]>) {
  return vi.fn(() => {
    const tick = ticks.length > 1 ? ticks.shift() : ticks[0];
    return Promise.resolve(page(tick ? tick(Date.now()) : []));
  });
}

const EMPTY_REPORT: FleetVerifyReport = {
  status: 'healthy',
  planes: null,
  findings: [],
  summary: { checked: 0, ok: 0, findings: 0 },
};

function readinessReport(code: string, detail: string): FleetVerifyReport {
  return {
    status: 'findings',
    planes: null,
    findings: [{ node: null, kind: 'boot-readiness', healable: false, detail, code }],
    summary: { checked: 0, ok: 0, findings: 1 },
  };
}

function hydraOsLiveStep(): NonNullable<LifecycleJobRow['latestStep']> {
  return {
    id: 'evt-1',
    sagaName: 'collect_inventory',
    stepName: 'wait_for_brokkr_live',
    eventType: 'step.started',
    status: 'running',
    attempt: 1,
    error: null,
    occurredAtMs: null,
    recordedAtMs: 0,
  };
}

function makeService(
  deadlineMs = 200,
  roster: RosterNode[] = VM_ROSTER,
  list = scriptPages(),
  opts: { power?: Machine['power']; readiness?: FleetVerifyReport } = {},
) {
  const run: RunState = {
    runId: 'discover-run',
    section: 'fleet',
    opId: 'discover',
    label: 'discover',
    status: 'running',
    startedAt: 1,
    exitCode: null,
    log$: new Subject<string>(),
    lines: [],
    bytes: 0,
    nodeIndex: null,
  };
  const runner = {
    create: vi.fn(() => run),
    emit: vi.fn((r: RunState, text: string) => {
      r.lines.push(text);
    }),
    finalize: vi.fn((r: RunState, code: number | null) => {
      if (r.status !== 'running') return;
      r.exitCode = code;
      r.status = code === 0 ? 'passed' : 'failed';
    }),
  };
  const lease = { key: 'node', bind: vi.fn(), release: vi.fn() };
  const acquire = vi.fn(() => lease);
  const machines = vi.fn(() =>
    Promise.resolve(
      roster.map(
        (n): Machine => ({
          name: n.name,
          kind: n.kind,
          power: opts.power ?? 'on',
          configured: true,
          deviceId: n.deviceId,
          bmc: null,
        }),
      ),
    ),
  );
  const readiness = { getBootReadiness: vi.fn(() => Promise.resolve(opts.readiness ?? EMPTY_REPORT)) };
  const svc = new FleetResetService(
    runner as unknown as RunnerService,
    {} as never,
    { roster: () => roster, machines } as never,
    { acquire } as never,
    {} as never,
    { list },
    readiness,
  );
  Object.assign(svc, { discoverDeadlineMs: deadlineMs });
  return { svc, runner, run, acquire, list, readiness };
}

const SSD2 = { code: 200, body: { storageLayouts: { configs: [{ disk_group_name: 'SSD', disks: [{}, {}] }] } } };
const SSD3 = { code: 200, body: { storageLayouts: { configs: [{ disk_group_name: 'SSD', disks: [{}, {}, {}] }] } } };

function wireHub(...serverResponses: Array<{ code: number; body: unknown }>) {
  vi.mocked(hubApiSignIn).mockResolvedValue(new Map());
  const last = serverResponses[serverResponses.length - 1];
  vi.mocked(hubApiFetch).mockImplementation((_base, _jar, method) =>
    method === 'POST'
      ? Promise.resolve({ code: 200, body: { jobId: 'inventory-cron-x' } })
      : Promise.resolve(serverResponses.shift() ?? last),
  );
}

afterEach(() => vi.clearAllMocks());

describe('FleetResetService.discoverNative', () => {
  it('finalizes 0 and says no-op when the job completes and the layout did not change', async () => {
    wireHub(SSD2, SSD2);
    const list = scriptPages(
      (now) => [
        job({ id: 'job-fresh', phase: 'RUNNING', createdAtMs: now }),
        job({ id: 'job-old', phase: 'COMPLETED', createdAtMs: now - 3_600_000 }),
      ],
      (now) => [
        job({ id: 'job-provision', jobType: 'Provision', phase: 'FAILED', createdAtMs: now }),
        job({ id: 'job-fresh', phase: 'COMPLETED', createdAtMs: now }),
        job({ id: 'job-old', phase: 'COMPLETED', createdAtMs: now - 3_600_000 }),
      ],
    );
    const { svc, runner, run } = makeService(undefined, VM_ROSTER, list);

    svc.discoverNative(VM_ROSTER[0]);

    await vi.waitFor(() => expect(runner.finalize).toHaveBeenCalledWith(run, 0));
    expect(run.status).toBe('passed');
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ deviceId: VM_ROSTER[0].deviceId, phases: [] }));
    const log = run.lines.join('');
    expect(log).toContain('layout unchanged — no-op');
    expect(log).toContain('job-fresh');
    expect(log).not.toContain('job-old');
    expect(log).not.toContain('job-provision');
  });

  it('finalizes 0 and reports the change when the job completes with a different layout', async () => {
    wireHub(SSD2, SSD3);
    const { svc, runner, run } = makeService(
      undefined,
      VM_ROSTER,
      scriptPages((now) => [job({ id: 'job-fresh', phase: 'COMPLETED', createdAtMs: now })]),
    );

    svc.discoverNative(VM_ROSTER[0]);

    await vi.waitFor(() => expect(runner.finalize).toHaveBeenCalledWith(run, 0));
    const log = run.lines.join('');
    expect(log).not.toContain('no-op');
    expect(log).toContain('from 2 disk(s) in [SSD] to 3 disk(s) in [SSD]');
  });

  it('finalizes 1 and names the phase and job when the job fails', async () => {
    wireHub(SSD2);
    const { svc, runner, run } = makeService(
      undefined,
      VM_ROSTER,
      scriptPages((now) => [job({ id: 'job-fresh', phase: 'FAILED', error: 'agent unreachable', createdAtMs: now })]),
    );

    svc.discoverNative(VM_ROSTER[0]);

    await vi.waitFor(() => expect(runner.finalize).toHaveBeenCalledWith(run, 1));
    expect(run.status).toBe('failed');
    const log = run.lines.join('');
    expect(log).toMatch(/job-fresh ended FAILED: agent unreachable/);
  });

  it('follows the in-flight job a coalesced request joined until it ends', async () => {
    wireHub(SSD2);
    const list = scriptPages(
      (now) => [
        job({ id: 'job-done', phase: 'COMPLETED', createdAtMs: now - 60_000 }),
        job({ id: 'job-inflight', phase: 'RUNNING', createdAtMs: now - 120_000 }),
      ],
      (now) => [
        job({ id: 'job-done', phase: 'COMPLETED', createdAtMs: now - 60_000 }),
        job({ id: 'job-inflight', phase: 'ABORTED', createdAtMs: now - 120_000 }),
      ],
    );
    const { svc, runner, run } = makeService(undefined, VM_ROSTER, list);

    svc.discoverNative(VM_ROSTER[0]);

    await vi.waitFor(() => expect(runner.finalize).toHaveBeenCalledWith(run, 1));
    expect(run.lines.join('')).toContain('job-inflight ended ABORTED');
  });

  it('finalizes 1 and says no job was seen when none appears before the deadline', async () => {
    wireHub(SSD2);
    const { svc, runner, run, list } = makeService(20);

    svc.discoverNative(VM_ROSTER[0]);

    await vi.waitFor(() => expect(runner.finalize).toHaveBeenCalledWith(run, 1));
    expect(list).toHaveBeenCalled();
    expect(run.lines.join('')).toContain('no InventoryCollection lifecycle job seen');
  });

  it('finalizes 1 and names the job still in flight at the deadline', async () => {
    wireHub(SSD2);
    const { svc, runner, run } = makeService(
      20,
      VM_ROSTER,
      scriptPages((now) => [job({ id: 'job-fresh', phase: 'DISPATCHED', createdAtMs: now })]),
    );

    svc.discoverNative(VM_ROSTER[0]);

    await vi.waitFor(() => expect(runner.finalize).toHaveBeenCalledWith(run, 1));
    expect(run.lines.join('')).toContain('job-fresh still DISPATCHED');
  });

  it('refuses at once when the node is powered off, without requesting collection', async () => {
    wireHub(SSD2);
    const { svc, runner, run, list } = makeService(200, VM_ROSTER, scriptPages(), { power: 'off' });

    svc.discoverNative(VM_ROSTER[0]);

    await vi.waitFor(() => expect(runner.finalize).toHaveBeenCalledWith(run, 1));
    expect(run.lines.join('')).toContain('cpu-1 is powered off');
    expect(hubApiFetch).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
  });

  it('fails before the deadline naming the boot-readiness finding when the job waits for Hydra OS Live behind a dead boot chain', async () => {
    wireHub(SSD2);
    const { svc, runner, run, readiness } = makeService(
      500,
      VM_ROSTER,
      scriptPages((now) => [
        job({ id: 'job-fresh', phase: 'RUNNING', createdAtMs: now, latestStep: hydraOsLiveStep() }),
      ]),
      { readiness: readinessReport('PXE-105', 'PXE-105 error: bridge-1 is not answering on its PXE port') },
    );
    Object.assign(svc, { hydraOsLiveStallMs: 0 });

    svc.discoverNative(VM_ROSTER[0]);

    await vi.waitFor(() => expect(runner.finalize).toHaveBeenCalledWith(run, 1));
    const log = run.lines.join('');
    expect(log).toContain('PXE-105');
    expect(log).not.toContain('still RUNNING');
    expect(readiness.getBootReadiness).toHaveBeenCalledWith('cpu-1');
  });

  it('keeps waiting to the deadline when boot readiness reports only a warning', async () => {
    wireHub(SSD2);
    const { svc, runner, run } = makeService(
      20,
      VM_ROSTER,
      scriptPages((now) => [
        job({ id: 'job-fresh', phase: 'RUNNING', createdAtMs: now, latestStep: hydraOsLiveStep() }),
      ]),
      { readiness: readinessReport('PXE-107', 'PXE-107 warn: the hub could not be read') },
    );
    Object.assign(svc, { hydraOsLiveStallMs: 0 });

    svc.discoverNative(VM_ROSTER[0]);

    await vi.waitFor(() => expect(runner.finalize).toHaveBeenCalledWith(run, 1));
    expect(run.lines.join('')).toContain('job-fresh still RUNNING');
  });

  it('warns exactly once across unparsable server payloads and treats storageLayouts as empty', async () => {
    const unparsable = { code: 200, body: { storageLayouts: { configs: 'not-an-array' } } };
    wireHub(unparsable, unparsable);
    const { svc, runner, run } = makeService(
      undefined,
      VM_ROSTER,
      scriptPages((now) => [job({ id: 'job-fresh', phase: 'COMPLETED', createdAtMs: now })]),
    );

    svc.discoverNative(VM_ROSTER[0]);

    await vi.waitFor(() => expect(runner.finalize).toHaveBeenCalledWith(run, 0));
    expect(run.lines.filter((l) => l.includes("hub server payload didn't parse"))).toHaveLength(1);
    expect(run.lines.join('')).toContain('storageLayouts has 0 disk(s)');
  });

  it('treats a non-200 server response as an empty signature without warning', async () => {
    wireHub({ code: 500, body: null }, SSD2);
    const { svc, runner, run } = makeService(
      undefined,
      VM_ROSTER,
      scriptPages((now) => [job({ id: 'job-fresh', phase: 'COMPLETED', createdAtMs: now })]),
    );

    svc.discoverNative(VM_ROSTER[0]);

    await vi.waitFor(() => expect(runner.finalize).toHaveBeenCalledWith(run, 0));
    expect(run.lines.filter((l) => l.includes("hub server payload didn't parse"))).toHaveLength(0);
    expect(run.lines.join('')).toContain('storageLayouts has 0 disk(s)');
  });
});

describe('FleetResetService.discover by roster node', () => {
  it('posts the pxe-derived device id when discovering a bare-metal machine', async () => {
    const { svc, runner } = makeService(0, BM_ROSTER);
    vi.mocked(hubApiSignIn).mockResolvedValue(new Map());
    vi.mocked(hubApiFetch).mockImplementation((_base, _jar, method) =>
      method === 'POST'
        ? Promise.resolve({ code: 200, body: { jobId: 'job-1' } })
        : Promise.resolve({ code: 200, body: { storageLayouts: { configs: [] } } }),
    );

    svc.discover('metal-1');

    await vi.waitFor(() => expect(runner.finalize).toHaveBeenCalled());
    const post = vi.mocked(hubApiFetch).mock.calls.find(([, , method]) => method === 'POST');
    expect(post?.[3]).toBe(`/api/v1/servers/${bmDeviceUuid('00:00:5e:00:53:b1')}/collect-inventory`);
  });

  it('rejects an unknown machine name with 404 before creating a run', () => {
    const { svc, runner } = makeService(0, BM_ROSTER);

    expect(() => svc.discover('ghost')).toThrow(NotFoundException);
    expect(runner.create).not.toHaveBeenCalled();
  });

  it('rejects a dormant node with 400 before taking the node lease or creating a run', () => {
    const { svc, runner, acquire } = makeService(0, DORMANT_ROSTER);

    expect(() => svc.discover('disc-1')).toThrow(BadRequestException);
    expect(acquire).not.toHaveBeenCalled();
    expect(runner.create).not.toHaveBeenCalled();
    expect(hubApiFetch).not.toHaveBeenCalled();
  });
});
