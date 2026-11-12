// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ApplyPlan, FleetPending, Run, StackPending } from '@/contract';
import { ApplyProvider, useApplyRunner } from '@/lib/apply-context';
import { ConfigDraftProvider } from '@/lib/config-draft';

const { lab } = vi.hoisted(() => ({
  lab: {
    pending: undefined as { status: number; body: unknown } | undefined,
    pendingErr: undefined as unknown,
    fleet: undefined as { status: number; body: unknown } | undefined,
    reloadGroups: [] as string[],
    reloadFails: undefined as unknown,
    redeployCalls: 0,
    started: [] as unknown[],
    opIds: ['fleet-apply', 'fleet-planes-apply', 'fleet-rebuild', 'reinit'],
    run: undefined as { status: number; body: unknown } | undefined,
    runs: [] as Run[],
    plan: undefined as { status: number; body: ApplyPlan } | undefined,
  },
}));

vi.mock('@/lib/api', () => ({
  tsr: {
    getStackPending: {
      useQuery: () => ({ data: lab.pending, error: lab.pendingErr, refetch: () => Promise.resolve() }),
    },
    getFleetConfig: { useQuery: () => ({ data: lab.fleet, refetch: () => Promise.resolve() }) },
    getFleetApplyPlan: { useQuery: () => ({ data: lab.plan }) },
    listRuns: { useQuery: () => ({ data: { status: 200, body: lab.runs } }) },
    reloadService: {
      useMutation: () => ({
        isPending: false,
        mutate: (
          v: { body: { group: string } },
          opts?: { onSuccess?: (r: { body: { runId: string } }) => void; onError?: (e: unknown) => void },
        ) => {
          lab.reloadGroups.push(v.body.group);
          if (lab.reloadFails) opts?.onError?.(lab.reloadFails);
          else opts?.onSuccess?.({ body: { runId: 'run-reload' } });
        },
      }),
    },
    redeployStack: {
      useMutation: () => ({
        isPending: false,
        mutate: (_v: unknown, opts?: { onSuccess?: (r: { body: { runId: string } }) => void }) => {
          lab.redeployCalls += 1;
          opts?.onSuccess?.({ body: { runId: 'run-redeploy' } });
        },
      }),
    },
    getRun: { useQuery: () => ({ data: lab.run }) },
    putStackConfig: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
    listStackOps: {
      useQuery: () => ({
        data: {
          status: 200,
          body: lab.opIds.map((id) => ({
            id,
            label: id,
            task: id,
            description: id,
            section: 'stack',
            group: id === 'reinit' || id === 'fleet-rebuild' ? 'destructive' : 'bringup',
            destructive: id === 'reinit' || id === 'fleet-rebuild',
            needsSudo: false,
            lanes:
              id === 'reinit' || id === 'fleet-planes-apply'
                ? ['stack', 'fleet']
                : id.startsWith('fleet')
                  ? ['fleet']
                  : ['stack'],
          })),
        },
      }),
    },
    getSudoStatus: {
      useQuery: () => ({
        data: { status: 200, body: { available: true } },
        refetch: () => Promise.resolve({ data: { status: 200, body: { available: true } } }),
      }),
    },
    cacheSudo: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
    startStackRun: {
      useMutation: () => ({
        isPending: false,
        mutateAsync: (v: { body: unknown }) => {
          lab.started.push(v.body);
          return Promise.resolve({ status: 200, body: { runId: 'run-op' } });
        },
      }),
    },
  },
}));
vi.mock('@/lib/use-log-stream', () => ({
  useLogStream: () => ({ logRef: { current: null }, logHtml: '', logText: '', open: () => {} }),
  usePaintedHtml: () => ({ current: null }),
}));
vi.mock('@/lib/toast', () => ({ useToast: () => ({ ok: () => {}, error: () => {}, info: () => {} }) }));
vi.mock('@/lib/use-apply-confirm', () => ({
  useApplyConfirm: () => ({
    confirmApply: () => Promise.resolve({ proceed: true, allowDataLoss: true }),
    prompt: () => Promise.resolve(false),
  }),
}));

import { ApplyPanel } from './apply-panel';

const pending = (over: Partial<StackPending> = {}): StackPending => ({
  seeded: true,
  savedNotApplied: { paths: [], classes: [] },
  strongestClass: null,
  rebindArmed: false,
  restart: { status: 'idle' },
  resetRequired: [],
  unknownSince: null,
  zoneSteps: [],
  ...over,
});

const Providers = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>
    <ConfigDraftProvider>
      <ApplyProvider>{children}</ApplyProvider>
    </ConfigDraftProvider>
  </QueryClientProvider>
);
const open = () => render(<ApplyPanel />, { wrapper: Providers });

const fleetPending = (over: Partial<FleetPending> = {}): FleetPending => ({
  inSync: false,
  severity: 'hot-appliable',
  desiredDigest: 'a',
  appliedDigest: 'b',
  appliedAt: null,
  summary: { added: 1, removed: 0, changed: 0, unchanged: 2 },
  nodes: { added: [], removed: [], changed: [] },
  network: { changed: false, fields: [] },
  note: null,
  ...over,
});

const ledgerRun = (over: Partial<Run> & Pick<Run, 'opId'>): Run => ({
  runId: `r-${over.opId}`,
  section: 'stack',
  label: over.opId,
  status: 'running',
  startedAt: 1_000_000,
  finishedAt: null,
  exitCode: null,
  nodeIndex: null,
  origin: null,
  hasLog: true,
  hasResult: false,
  ...over,
});

function RunOpButton({ opId }: { opId: string }) {
  const runner = useApplyRunner();
  return <button onClick={() => runner.runOp(opId)}>{`run ${opId}`}</button>;
}

afterEach(cleanup);
beforeEach(() => {
  lab.pending = { status: 200, body: pending() };
  lab.pendingErr = undefined;
  lab.fleet = { status: 200, body: { pending: null } };
  lab.reloadGroups = [];
  lab.reloadFails = undefined;
  lab.redeployCalls = 0;
  lab.started = [];
  lab.run = undefined;
  lab.runs = [];
  lab.plan = undefined;
});

describe('ApplyPanel — a read that failed is never a clean stack', () => {
  it('reports the read failure rather than rendering nothing', () => {
    lab.pendingErr = new Error('the endpoint is down');

    open();

    expect(screen.getByText(/could not be read/)).toBeTruthy();
    expect(screen.getByText(/An empty panel here would be a guess/)).toBeTruthy();
  });

  it('reports a non-200 answer as a failure too, not as nothing pending', () => {
    lab.pending = { status: 503, body: {} };

    open();

    expect(screen.getByText(/answered 503/)).toBeTruthy();
  });

  it('says saving is refused when the seed failed', () => {
    lab.pending = { status: 200, body: pending({ seeded: false }) };

    open();

    expect(screen.getByText(/saving is refused/)).toBeTruthy();
  });

  it('renders nothing at all on a clean stack', () => {
    const { container } = open();

    expect(container.textContent).toBe('');
  });
});

describe('ApplyPanel — one button per outstanding row', () => {
  it('offers the hub reload for a hub path, and runs it', () => {
    lab.pending = {
      status: 200,
      body: pending({ savedNotApplied: { paths: ['stackDefaults.hub.LOG_LEVEL'], classes: ['reload-hub'] } }),
    };

    open();
    fireEvent.click(screen.getByRole('button', { name: /^Apply / }));

    expect(lab.reloadGroups).toEqual(['hub']);
  });

  it('offers the redeploy for a port path, which a reload cannot deliver', () => {
    lab.pending = {
      status: 200,
      body: pending({ savedNotApplied: { paths: ['ports.postgres'], classes: ['rebind-recreate'] } }),
    };

    open();
    fireEvent.click(screen.getByRole('button', { name: /^Apply / }));

    expect(lab.redeployCalls).toBe(1);
    expect(lab.reloadGroups).toEqual([]);
  });

  it('routes a datastore reset through the op gate rather than a bare run', async () => {
    lab.pending = {
      status: 200,
      body: pending({
        savedNotApplied: { paths: ['identity.pg.user'], classes: ['datastore-reset'] },
        resetRequired: ['identity.pg.user'],
      }),
    };

    open();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Apply / }));
    });

    expect(await screen.findByText('Confirm: reinit')).toBeTruthy();
    expect(lab.started).toEqual([]);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Run anyway' }));
    });

    expect(lab.started).toEqual([{ opId: 'reinit', allowDataLoss: false, force: false, confirmDestructive: true }]);
  });

  it('renders no button at all for a path no rule owns', () => {
    lab.pending = { status: 200, body: pending({ savedNotApplied: { paths: ['nothing.owns.this'], classes: [] } }) };

    open();

    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText(/no action applies this/)).toBeTruthy();
  });

  it('names a failed recreation and offers nothing that would hide it', () => {
    lab.pending = { status: 200, body: pending({ restart: { status: 'failed' } }) };

    open();

    expect(screen.getByText(/recreation is failed/)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('names a run that failed to start instead of reporting nothing', () => {
    lab.reloadFails = new Error('process-compose is not running');
    lab.pending = {
      status: 200,
      body: pending({ savedNotApplied: { paths: ['stackDefaults.hub.LOG_LEVEL'], classes: ['reload-hub'] } }),
    };

    open();
    fireEvent.click(screen.getByRole('button', { name: /^Apply / }));

    expect(screen.getByText(/process-compose is not running/)).toBeTruthy();
  });

  it('refuses a second run while the first is still in flight', () => {
    lab.pending = {
      status: 200,
      body: pending({ savedNotApplied: { paths: ['ports.postgres'], classes: ['rebind-recreate'] } }),
    };

    open();
    fireEvent.click(screen.getByRole('button', { name: /^Apply / }));

    expect(lab.redeployCalls).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: /^Apply / }));
    expect(lab.redeployCalls).toBe(1);
  });

  it('marks the run passed once it ends and hides its log on dismiss', () => {
    lab.pending = {
      status: 200,
      body: pending({ savedNotApplied: { paths: ['ports.postgres'], classes: ['rebind-recreate'] } }),
    };
    lab.run = { status: 200, body: { runId: 'run-redeploy', status: 'running' } };

    const { rerender } = open();
    fireEvent.click(screen.getByRole('button', { name: /^Apply / }));
    expect(screen.getByText('redeploy')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'dismiss' })).toBeNull();

    lab.run = { status: 200, body: { runId: 'run-redeploy', status: 'passed' } };
    rerender(<ApplyPanel />);

    expect(screen.getByText('passed')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'dismiss' }));
    expect(screen.queryByText('redeploy')).toBeNull();
    expect(screen.queryByText('passed')).toBeNull();
  });

  it('marks a failed run failed and keeps its log until dismissed', () => {
    lab.pending = {
      status: 200,
      body: pending({ savedNotApplied: { paths: ['ports.postgres'], classes: ['rebind-recreate'] } }),
    };
    lab.run = { status: 200, body: { runId: 'run-redeploy', status: 'running' } };

    const { rerender } = open();
    fireEvent.click(screen.getByRole('button', { name: /^Apply / }));
    lab.run = { status: 200, body: { runId: 'run-redeploy', status: 'failed' } };
    rerender(<ApplyPanel />);

    expect(screen.getByText('failed')).toBeDefined();
    expect(screen.getByText('redeploy')).toBeDefined();
  });

  it('colors a cancelled run dim, as the dashboard, results and console pages do', () => {
    lab.pending = {
      status: 200,
      body: pending({ savedNotApplied: { paths: ['ports.postgres'], classes: ['rebind-recreate'] } }),
    };
    lab.run = { status: 200, body: { runId: 'run-redeploy', status: 'running' } };

    const { rerender } = open();
    fireEvent.click(screen.getByRole('button', { name: /^Apply / }));
    lab.run = { status: 200, body: { runId: 'run-redeploy', status: 'cancelled' } };
    rerender(<ApplyPanel />);

    expect(screen.getByText('cancelled').className).toBe('text-text-dim');
  });

  it('offers the fleet apply from the engine drift and posts the data-loss consent from the plan modal', async () => {
    lab.fleet = { status: 200, body: { pending: fleetPending() } };

    open();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Apply / }));
    });

    expect(lab.started).toEqual([
      { opId: 'fleet-apply', allowDataLoss: true, force: false, confirmDestructive: false },
    ]);
  });

  it('the fleet row button reads Apply (full rebuild) ⚠ from the plan', () => {
    lab.fleet = { status: 200, body: { pending: fleetPending() } };
    lab.plan = {
      status: 200,
      body: { fallbackFullRebuild: true, reason: 'zone moved', dataLoss: false, etaSec: 600, items: [] },
    };

    open();

    expect(screen.getByRole('button', { name: /^Apply / }).textContent).toBe('Apply (full rebuild) ⚠');
  });

  it('a running reinit in the ledger disables the fleet row and names it in the title', () => {
    lab.fleet = { status: 200, body: { pending: fleetPending() } };
    lab.runs = [ledgerRun({ opId: 'reinit', label: 'reinit' })];

    open();
    const button = screen.getByRole('button', { name: /^Apply / });

    expect(button.textContent).toBe('busy');
    expect(button.getAttribute('title')).toBe('reinit is running');
    expect(button.hasAttribute('disabled')).toBe(true);
  });
});

describe('ApplyPanel — the fleet row details', () => {
  it('the fleet row discloses each changed node and the network fields', () => {
    lab.fleet = {
      status: 200,
      body: {
        pending: fleetPending({
          severity: 'needs-full-rebuild',
          summary: { added: 1, removed: 1, changed: 1, unchanged: 0 },
          nodes: {
            added: [{ name: 'node-4', zone: 'z' }],
            removed: [{ name: 'node-0', zone: 'z' }],
            changed: [{ name: 'node-1', fields: [{ field: 'cpus', from: '2', to: '4' }] }],
          },
          network: { changed: true, fields: ['dhcp'] },
        }),
      },
    };

    open();

    expect(screen.getByText('what changed?')).toBeTruthy();
    expect(screen.getByText('node-1: cpus 2→4')).toBeTruthy();
    expect(screen.getByText('+ node-4 (new)')).toBeTruthy();
    expect(screen.getByText('− node-0 (removed)')).toBeTruthy();
    expect(screen.getByText('network: dhcp changed — full rebuild')).toBeTruthy();
  });

  it('the planes row lists no node drift', () => {
    lab.fleet = {
      status: 200,
      body: {
        pending: fleetPending({
          severity: 'planes-change',
          nodes: { added: [{ name: 'node-4', zone: 'z' }], removed: [], changed: [] },
        }),
      },
    };

    open();

    expect(screen.queryByText('what changed?')).toBeNull();
  });
});

describe('ApplyPanel — the reset after a failed fleet apply', () => {
  const failedApply = (over: Partial<Run> = {}): Run =>
    ledgerRun({ opId: 'fleet-apply', status: 'failed', finishedAt: 1_100_000, exitCode: 1, ...over });

  it('a failed fleet-apply run in the ledger shows Rebuild fleet with copy naming the skipped iPXE re-bake and bare-metal steps', () => {
    lab.fleet = { status: 200, body: { pending: fleetPending() } };
    lab.runs = [failedApply()];

    open();

    expect(screen.getByRole('button', { name: 'Rebuild fleet ⚠' })).toBeTruthy();
    expect(screen.getByText(/The last fleet apply failed .* ago and the fleet is still out of sync/)).toBeTruthy();
    expect(screen.getByText(/skips the iPXE re-bake and the bare-metal steps/)).toBeTruthy();
  });

  it('the reset button launches fleet-rebuild through the destructive gate and tracks it in the panel', async () => {
    lab.fleet = { status: 200, body: { pending: fleetPending() } };
    lab.runs = [failedApply()];
    lab.run = { status: 200, body: { runId: 'run-op', status: 'running' } };

    open();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Rebuild fleet ⚠' }));
    });
    expect(lab.started).toEqual([]);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Run anyway' }));
    });

    expect(lab.started).toEqual([
      { opId: 'fleet-rebuild', allowDataLoss: false, force: false, confirmDestructive: true },
    ]);
    expect(screen.getByText('fleet-rebuild')).toBeTruthy();
  });

  it('no reset is offered when the latest fleet run passed / was cancelled / the fleet is in sync / on planes-change', () => {
    const cases: [Run[], FleetPending][] = [
      [[failedApply(), failedApply({ runId: 'r2', status: 'passed', startedAt: 2_000_000 })], fleetPending()],
      [[failedApply({ status: 'cancelled' })], fleetPending()],
      [[failedApply()], fleetPending({ inSync: true, severity: 'in-sync' })],
      [[failedApply()], fleetPending({ severity: 'planes-change' })],
    ];
    for (const [runs, fleet] of cases) {
      lab.runs = runs;
      lab.fleet = { status: 200, body: { pending: fleet } };
      open();
      expect(screen.queryByRole('button', { name: 'Rebuild fleet ⚠' })).toBeNull();
      cleanup();
    }
  });

  it('the reset is offered again after a remount with the same ledger', () => {
    lab.fleet = { status: 200, body: { pending: fleetPending() } };
    lab.runs = [failedApply()];

    const first = open();
    first.unmount();
    open();

    expect(screen.getByRole('button', { name: 'Rebuild fleet ⚠' })).toBeTruthy();
  });

  it('the reset waits for a running fleet-lane op and names it', () => {
    lab.fleet = { status: 200, body: { pending: fleetPending() } };
    lab.runs = [failedApply(), ledgerRun({ opId: 'reinit', label: 'reinit', startedAt: 2_000_000 })];

    open();
    const button = screen.getByRole('button', { name: 'Rebuild fleet ⚠' });

    expect(button.hasAttribute('disabled')).toBe(true);
    expect(button.getAttribute('title')).toBe('reinit is running');
  });
});

describe('ApplyPanel — a run started by a page under the same provider', () => {
  const openWithConsumer = () =>
    render(
      <>
        <ApplyPanel />
        <RunOpButton opId="fleet-rebuild" />
      </>,
      { wrapper: Providers },
    );

  it('runOp(fleet-rebuild) from a consumer of the provider shows its log and finished state in the panel', async () => {
    lab.run = { status: 200, body: { runId: 'run-op', status: 'running' } };

    const { rerender } = openWithConsumer();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'run fleet-rebuild' }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Run anyway' }));
    });

    expect(lab.started).toEqual([
      { opId: 'fleet-rebuild', allowDataLoss: false, force: false, confirmDestructive: true },
    ]);
    expect(screen.getByText('fleet-rebuild')).toBeTruthy();

    lab.run = { status: 200, body: { runId: 'run-op', status: 'passed' } };
    rerender(
      <>
        <ApplyPanel />
        <RunOpButton opId="fleet-rebuild" />
      </>,
    );

    expect(screen.getByText('passed')).toBeTruthy();
  });

  it.each([
    ['the pending read failed', () => (lab.pendingErr = new Error('the endpoint is down'))],
    ['the seed failed', () => (lab.pending = { status: 200, body: pending({ seeded: false }) })],
  ])('runOp(fleet-rebuild) still shows its gate when %s', async (_state, arrange) => {
    arrange();

    openWithConsumer();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'run fleet-rebuild' }));
    });

    expect(screen.getByText('Confirm: fleet-rebuild')).toBeTruthy();
    expect(lab.started).toEqual([]);
  });

  it.each([
    ['the pending read failed', () => (lab.pendingErr = new Error('the endpoint is down'))],
    ['the seed failed', () => (lab.pending = { status: 200, body: pending({ seeded: false }) })],
  ])('a run started while %s still shows its log and finished state', async (_state, arrange) => {
    arrange();
    lab.run = { status: 200, body: { runId: 'run-op', status: 'running' } };

    const { rerender } = openWithConsumer();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'run fleet-rebuild' }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Run anyway' }));
    });

    expect(screen.getByText('fleet-rebuild')).toBeTruthy();

    lab.run = { status: 200, body: { runId: 'run-op', status: 'passed' } };
    rerender(
      <>
        <ApplyPanel />
        <RunOpButton opId="fleet-rebuild" />
      </>,
    );

    expect(screen.getByText('passed')).toBeTruthy();
  });

  it('runOp refuses while a lane conflict is running', async () => {
    lab.runs = [ledgerRun({ opId: 'fleet-apply' })];

    openWithConsumer();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'run fleet-rebuild' }));
    });

    expect(screen.queryByText('Confirm: fleet-rebuild')).toBeNull();
    expect(lab.started).toEqual([]);
  });
});
