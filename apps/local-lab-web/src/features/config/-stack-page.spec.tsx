// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { rejectionLine } from '@/components/config/rejected-writes';
import type { ConfigTreeEntry, RejectedEntry, StackConfig } from '@/contract';
import { ConfigDraftProvider } from '@/lib/config-draft';
import { ToastProvider } from '@/lib/toast';

const { lab } = vi.hoisted(() => ({
  lab: {
    cfg: undefined as { status: number; body: unknown } | undefined,
    tree: undefined as { status: number; body: unknown } | undefined,
    treeErr: undefined as unknown,
    putBody: undefined as unknown,
    putOptions: undefined as { onSuccess?: (r: { body: unknown }) => void; onError?: (e: unknown) => void } | undefined,
    branchPending: undefined as string | undefined,
    blocker: undefined as
      | {
          shouldBlockFn: (location: { current: { pathname: string }; next: { pathname: string } }) => boolean;
          enableBeforeUnload: boolean;
        }
      | undefined,
    blockerStatus: 'idle' as string,
    blockerResets: 0,
    checkouts: [] as string[],
    reloadFails: undefined as unknown,
    reloadCalls: 0,
    redeployCalls: 0,
  },
}));

vi.mock('@tanstack/react-router', () => ({
  useBlocker: (options: typeof lab.blocker) => {
    lab.blocker = options;
    return {
      status: lab.blockerStatus,
      proceed: () => {},
      reset: () => {
        lab.blockerResets += 1;
      },
    };
  },
}));
vi.mock('@/lib/api', async () => {
  const { useQuery } = await import('@tanstack/react-query');
  return {
    tsr: {
      getStackConfig: { useQuery: () => ({ data: lab.cfg, refetch: () => Promise.resolve() }) },
      getConfigTree: {
        useQuery: (opts: { queryKey: readonly unknown[] }) => {
          const q = useQuery({
            queryKey: opts.queryKey,
            queryFn: () => lab.tree,
            initialData: lab.tree,
            staleTime: Infinity,
          });
          return { data: q.data, error: lab.treeErr, refetch: q.refetch };
        },
      },
      putStackConfig: {
        useMutation: () => ({
          isPending: false,
          mutate: (vars: { body: unknown }, opts: typeof lab.putOptions) => {
            lab.putBody = vars.body;
            lab.putOptions = opts;
          },
        }),
      },
      reloadService: {
        useMutation: () => ({
          isPending: false,
          mutate: (
            _v: unknown,
            opts?: { onSuccess?: (r: { body: { runId: string } }) => void; onError?: (e: unknown) => void },
          ) => {
            lab.reloadCalls += 1;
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
      getRun: { useQuery: () => ({ data: undefined }) },
    },
  };
});
vi.mock('@/lib/use-branch-checkout', () => ({
  useBranchCheckout: () => ({
    effective: () => ({ branch: 'master', error: null }),
    inputValue: () => lab.branchPending ?? 'master',
    setInput: () => {},
    pending: () => lab.branchPending,
    checkout: (branch: string) => {
      lab.checkouts.push(branch);
    },
    busy: false,
    rebuildRequired: false,
  }),
}));
vi.mock('@/lib/use-log-stream', () => ({
  useLogStream: () => ({ logRef: { current: null }, logHtml: '', logText: '', open: () => {} }),
  usePaintedHtml: () => ({ current: null }),
}));

import { ConfigStackPage } from './stack-page';

const knob = (over: Partial<StackConfig['knobs']['hub'][number]> = {}) => ({
  env: 'LOG_LEVEL',
  label: 'Log level',
  group: 'Logging',
  kind: 'select' as const,
  default: 'debug',
  options: ['debug', 'info', 'warn'],
  path: 'stackDefaults.hub.LOG_LEVEL',
  writable: true,
  ...over,
});

const stackConfig = (over: Partial<StackConfig> = {}): StackConfig => ({
  seeded: true,
  slot: 0,
  knobs: { hub: [knob()], spoke: [] },
  ports: { hub: [], spoke: [] },
  servicePorts: [{ key: 'postgres', path: 'ports.postgres', group: 'Datastores', label: 'Postgres', value: 5432 }],
  values: { hub: {}, spoke: {} },
  topology: { zones: 1, bridges: 1 },
  identity: {
    pg: { user: 'brokkr', password: 'password', db: 'brokkr' },
    orgId: 'org',
    redis: { password: 'password' },
    mailpit: { password: 'password' },
  },
  osLayerCache: { originHost: 'assets.example.com', resolvers: '1.1.1.1' },
  lan: { mode: 'loopback', bindAddress: '', publicHost: '', datastoreAuth: true, expose: false },
  telemetry: { enable: false },
  ...over,
});

const entry = (over: Partial<ConfigTreeEntry> & { path: string }): ConfigTreeEntry => {
  const base: ConfigTreeEntry = {
    label: 'Label',
    group: 'Group',
    description: 'Why this knob exists.',
    value: 'same',
    default: 'same',
    definedIn: [],
    secret: false,
    overridden: false,
    writable: true,
    kind: 'text',
    choices: [],
    danger: false,
    applyClass: 'reload-hub',
    ...over,
  };
  return { ...base, overridden: over.overridden ?? base.value !== base.default };
};

function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <ToastProvider>
        <ConfigDraftProvider>{children}</ConfigDraftProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}

const open = () => render(<ConfigStackPage />, { wrapper: Providers });

afterEach(cleanup);

beforeEach(() => {
  lab.cfg = { status: 200, body: stackConfig() };
  lab.tree = { status: 200, body: { seeded: true, entries: [] } };
  lab.putBody = undefined;
  lab.putOptions = undefined;
  lab.branchPending = undefined;
  lab.checkouts = [];
  lab.blocker = undefined;
  lab.blockerStatus = 'idle';
  lab.blockerResets = 0;
});

describe('ConfigStackPage', () => {
  beforeEach(() => {
    lab.putOptions = undefined;
    lab.treeErr = undefined;
  });

  it('refuses to save bare defaults back over the overlay when the seed failed', () => {
    lab.cfg = { status: 200, body: stackConfig({ seeded: false }) };
    open();

    fireEvent.change(screen.getByLabelText('Log level'), { target: { value: 'warn' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save config' }));

    expect(lab.putBody).toBeUndefined();
    expect(screen.getByText(/would erase the overlay/)).toBeTruthy();
  });

  it('keeps a dropped key on screen instead of a toast that fades', () => {
    open();
    fireEvent.change(screen.getByLabelText('Log level'), { target: { value: 'warn' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save config' }));
    act(() => {
      lab.putOptions?.onSuccess?.({
        body: {
          ok: true,
          applied: [],
          rejected: [{ path: 'stackDefaults.hub.LOG_LEVEL', reason: 'pinned', detail: 'BROKKR_HUB_LOG_LEVEL' }],
        },
      });
    });

    expect(screen.getByText(/stackDefaults\.hub\.LOG_LEVEL — pinned \(BROKKR_HUB_LOG_LEVEL\)/)).toBeTruthy();
    expect(screen.getByText('Not written:')).toBeTruthy();
  });

  it('renders every refused path through the shared component, one line each', () => {
    const refused: RejectedEntry[] = [
      { path: 'stackDefaults.hub.LOG_LEVEL', reason: 'pinned', detail: 'BROKKR_HUB_LOG_LEVEL' },
      { path: 'stackDefaults.spoke.SNMP_PORT', reason: 'not-coercible', detail: 'port' },
      { path: 'ports.postgres', reason: 'no-writer' },
    ];
    open();
    fireEvent.change(screen.getByLabelText('Log level'), { target: { value: 'warn' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save config' }));
    act(() => {
      lab.putOptions?.onSuccess?.({ body: { ok: true, applied: [], rejected: refused } });
    });

    for (const entry of refused) {
      expect(screen.getByText(rejectionLine(entry)).textContent).toBe(rejectionLine(entry));
    }
  });

  it('disables a knob an environment pin holds and names the variable', () => {
    lab.tree = {
      status: 200,
      body: {
        seeded: true,
        entries: [
          entry({ path: 'stackDefaults.hub.LOG_LEVEL', value: 'warn', default: 'debug', pinnedBy: 'BROKKR_LOG' }),
        ],
      },
    };
    open();

    expect(screen.getByLabelText('Log level')).toHaveProperty('disabled', true);
    expect(screen.getByText('unset BROKKR_LOG to edit this here')).toBeTruthy();
  });

  it('sends an edited port under its canonical path', () => {
    open();
    fireEvent.change(screen.getByLabelText('Postgres'), { target: { value: '5442' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save config' }));

    expect(lab.putBody).toMatchObject({ entries: { 'ports.postgres': '5442' } });
  });

  it('sends a value the server will refuse rather than dropping it silently', () => {
    open();
    fireEvent.change(screen.getByLabelText('Postgres'), { target: { value: '70000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save config' }));

    expect(lab.putBody).toMatchObject({ entries: { 'ports.postgres': '70000' } });
  });

  it('sends no entry for a port it did not touch', () => {
    open();
    fireEvent.change(screen.getByLabelText('Log level'), { target: { value: 'warn' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save config' }));

    expect(lab.putBody).toMatchObject({ entries: { 'stackDefaults.hub.LOG_LEVEL': 'warn' } });
    expect((lab.putBody as { entries: Record<string, string> }).entries['ports.postgres']).toBeUndefined();
  });

  it('floors the stack slot at zero', () => {
    open();
    const minus = screen.getByRole('button', { name: 'Decrease Stack slot' });

    expect(minus).toHaveProperty('disabled', true);
  });

  it('marks a changed knob in the rail so a section with edits is findable', () => {
    lab.tree = {
      status: 200,
      body: {
        seeded: true,
        entries: [entry({ path: 'stackDefaults.hub.LOG_LEVEL', value: 'warn', default: 'debug' })],
      },
    };
    open();

    expect(screen.getByTitle('1 changed')).toBeTruthy();
  });
});

describe('ConfigStackPage — a port another listener holds', () => {
  beforeEach(() => {
    lab.cfg = {
      status: 200,
      body: stackConfig({
        servicePorts: [
          { key: 'postgres', path: 'ports.postgres', group: 'Datastores', label: 'Postgres', value: 5432 },
          { key: 'redis', path: 'ports.redis', group: 'Datastores', label: 'Redis', value: 6379 },
          {
            key: 'thanosHttp',
            path: 'ports.thanosHttp',
            group: 'Observability',
            label: 'Thanos HTTP',
            value: 10902,
            readOnly: true,
          },
        ],
      }),
    };
  });

  it('warns under a port that another listener already holds', () => {
    open();
    fireEvent.change(screen.getByLabelText('Postgres'), { target: { value: '10902' } });

    const hint = screen.getByText('also used by Thanos HTTP');
    const input = screen.getByLabelText('Postgres');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(hint.id);
  });

  it('names the other field when two editable ports share a value', () => {
    open();
    fireEvent.change(screen.getByLabelText('Postgres'), { target: { value: '6379' } });

    expect(screen.getByText('also used by Redis')).toBeTruthy();
    expect(screen.getByLabelText('Postgres').getAttribute('aria-invalid')).toBe('true');
  });

  it('shows no hint for a free port', () => {
    open();
    fireEvent.change(screen.getByLabelText('Postgres'), { target: { value: '5442' } });

    expect(screen.queryByText(/also used by/)).toBeNull();
    expect(screen.getByLabelText('Postgres').getAttribute('aria-invalid')).toBeNull();
  });

  it('still sends the colliding value for the server to judge', () => {
    open();
    fireEvent.change(screen.getByLabelText('Postgres'), { target: { value: '10902' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save config' }));

    expect(lab.putBody).toMatchObject({ entries: { 'ports.postgres': '10902' } });
  });
});

describe('ConfigStackPage — a refused save', () => {
  it("surfaces the server's own message instead of a generic one", async () => {
    open();
    fireEvent.change(screen.getByLabelText('Log level'), { target: { value: 'warn' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save config' }));
    await act(async () => {
      lab.putOptions?.onError?.({ body: { error: 'slot 3 already claimed by /other/wt' } });
    });

    expect(screen.getByText(/slot 3 already claimed by \/other\/wt/)).toBeTruthy();
  });

  it('leaves the form dirty with the save still offered', async () => {
    open();
    fireEvent.change(screen.getByLabelText('Log level'), { target: { value: 'warn' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save config' }));
    await act(async () => {
      lab.putOptions?.onError?.({ body: { error: 'nope' } });
    });

    expect(screen.getByRole('button', { name: 'Save config' })).toBeTruthy();
  });

  it('does not clear the edit the operator made', async () => {
    open();
    fireEvent.change(screen.getByLabelText('Log level'), { target: { value: 'warn' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save config' }));
    await act(async () => {
      lab.putOptions?.onError?.({ body: { error: 'nope' } });
    });

    expect(screen.getByLabelText('Log level')).toHaveProperty('value', 'warn');
  });
});

describe('ConfigStackPage — a branch checkout while the seed has failed', () => {
  beforeEach(() => {
    lab.branchPending = 'other-branch';
    lab.cfg = {
      status: 200,
      body: stackConfig({ seeded: false, knobs: { hub: [knob({ group: 'Location' })], spoke: [] } }),
    };
  });

  it('stays editable, because a checkout never writes the overlay', () => {
    open();

    expect(screen.getByPlaceholderText('master')).toHaveProperty('disabled', false);
  });

  it('still blocks the save when a knob was edited too', () => {
    open();
    fireEvent.change(screen.getByLabelText('Log level'), { target: { value: 'warn' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save config' }));

    expect(lab.putBody).toBeUndefined();
  });
});

describe('ConfigStackPage — the changed-only filter', () => {
  it('hides a knob still sitting on the value nix declares', () => {
    open();

    fireEvent.click(screen.getByRole('button', { name: 'changed only' }));

    expect(screen.queryByLabelText('Log level')).toBeNull();
  });

  it('keeps a knob whose value differs from its default', () => {
    lab.tree = {
      status: 200,
      body: {
        seeded: true,
        entries: [entry({ path: 'stackDefaults.hub.LOG_LEVEL', value: 'warn', default: 'debug' })],
      },
    };
    open();

    fireEvent.click(screen.getByRole('button', { name: 'changed only' }));

    expect(screen.getByLabelText('Log level')).toBeTruthy();
  });

  it('leaves every knob on screen once the filter is off again', () => {
    open();
    const toggle = screen.getByRole('button', { name: 'changed only' });

    fireEvent.click(toggle);
    fireEvent.click(toggle);

    expect(screen.getByLabelText('Log level')).toBeTruthy();
  });
});

describe('ConfigStackPage — an environment pin', () => {
  it('leaves the knobs no pin holds editable', () => {
    lab.cfg = {
      status: 200,
      body: stackConfig({
        knobs: {
          hub: [
            knob({ pinnedBy: 'BROKKR_HUB_LOG_LEVEL' }),
            knob({ env: 'OTHER', label: 'Other', pinnedBy: undefined }),
          ],
          spoke: [],
        },
      }),
    };
    open();

    expect(screen.getByLabelText('Other')).toHaveProperty('disabled', false);
  });
});

describe('ConfigStackPage — the bar states what the edit will cost, before the save', () => {
  it('states no cost on a clean form', () => {
    open();

    expect(screen.queryByText(/needs a hub reload/)).toBeNull();
    expect(screen.queryByText(/a reload cannot pick it up/)).toBeNull();
  });

  it('names a hub reload as soon as a hub knob changes', () => {
    open();

    fireEvent.change(screen.getByLabelText('Log level'), { target: { value: 'warn' } });

    expect(screen.getByText(/needs a hub reload/)).toBeTruthy();
  });

  it('names the recreation a port needs, rather than the reload it outranks', () => {
    open();

    fireEvent.change(screen.getByLabelText('Postgres'), { target: { value: '5442' } });

    expect(screen.getByText(/a reload cannot pick it up/)).toBeTruthy();
    expect(screen.queryByText(/needs a hub reload/)).toBeNull();
  });

  it('carries no apply control of its own, since the panel above owns every one', () => {
    open();

    fireEvent.change(screen.getByLabelText('Log level'), { target: { value: 'warn' } });

    expect(screen.queryByRole('button', { name: 'reload hub' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'reload spoke' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'redeploy' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Save config' })).toBeTruthy();
  });
});

describe('ConfigStackPage — the provenance read failed', () => {
  beforeEach(() => {
    lab.cfg = { status: 200, body: stackConfig() };
    lab.tree = { status: 200, body: { seeded: true, entries: [] } };
    lab.treeErr = undefined;
  });

  it('says provenance could not be read rather than leaving every chip unexplained', () => {
    lab.treeErr = new Error('tree endpoint answered 500');

    open();

    expect(screen.getByText(/provenance could not be read/)).toBeTruthy();
    expect(screen.getByText(/tree endpoint answered 500/)).toBeTruthy();
  });

  it('says nothing about provenance when the read succeeded', () => {
    open();

    expect(screen.queryByText(/provenance could not be read/)).toBeNull();
  });
});

describe('ConfigStackPage — changed only reaches every field family', () => {
  beforeEach(() => {
    lab.cfg = { status: 200, body: stackConfig() };
    lab.tree = {
      status: 200,
      body: {
        seeded: true,
        entries: [
          entry({ path: 'ports.postgres', value: '5442', default: '5432' }),
          entry({ path: 'identity.pg.user', value: 'brokkr', default: 'brokkr' }),
        ],
      },
    };
    lab.treeErr = undefined;
  });

  it('shows a port and an identity field while the toggle is off', () => {
    open();

    expect(screen.queryByLabelText('Postgres')).not.toBeNull();
    expect(screen.queryByLabelText('Postgres user')).not.toBeNull();
  });

  it('hides the identity field that is on its declared value and keeps the changed port', () => {
    open();

    fireEvent.click(screen.getByRole('button', { name: /changed only/i }));

    expect(screen.queryByLabelText('Postgres')).not.toBeNull();
    expect(screen.queryByLabelText('Postgres user')).toBeNull();
  });
});

describe('ConfigStackPage — revert', () => {
  beforeEach(() => {
    lab.cfg = {
      status: 200,
      body: stackConfig({ values: { hub: { LOG_LEVEL: 'warn' }, spoke: {} } }),
    };
    lab.tree = {
      status: 200,
      body: {
        seeded: true,
        entries: [entry({ path: 'stackDefaults.hub.LOG_LEVEL', value: 'warn', default: 'debug' })],
      },
    };
    lab.treeErr = undefined;
  });

  it('sends null so the overlay key is dropped rather than set to the empty string', () => {
    open();

    fireEvent.click(screen.getByRole('button', { name: 'Revert Log level' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save config' }));

    expect(lab.putBody).toMatchObject({ entries: { 'stackDefaults.hub.LOG_LEVEL': null } });
  });

  it('never sends the empty string for a reverted knob', () => {
    open();

    fireEvent.click(screen.getByRole('button', { name: 'Revert Log level' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save config' }));

    const entries = (lab.putBody as { entries: Record<string, string | null> }).entries;
    expect(Object.values(entries)).not.toContain('');
  });
});

describe('ConfigStackPage — the apply bar header', () => {
  const editThree = () => {
    fireEvent.change(screen.getByLabelText('Log level'), { target: { value: 'warn' } });
    fireEvent.change(screen.getByLabelText('Other level'), { target: { value: 'info' } });
    fireEvent.change(screen.getByLabelText('Spoke log level'), { target: { value: 'warn' } });
  };

  beforeEach(() => {
    lab.cfg = {
      status: 200,
      body: stackConfig({
        knobs: {
          hub: [knob(), knob({ env: 'OTHER_LEVEL', label: 'Other level', path: 'stackDefaults.hub.OTHER_LEVEL' })],
          spoke: [knob({ label: 'Spoke log level', path: 'stackDefaults.spoke.LOG_LEVEL' })],
        },
      }),
    };
    lab.tree = { status: 200, body: { seeded: true, entries: [] } };
    lab.treeErr = undefined;
  });

  it('counts every dirty entry rather than reporting the dirty flag as one', () => {
    open();

    editThree();

    expect(screen.getByText(/3 unsaved/)).toBeTruthy();
    expect(screen.queryByText(/1 unsaved/)).toBeNull();
  });

  it('names both pending reload classes, since neither tied class dominates the other', () => {
    open();

    editThree();

    expect(screen.getByText(/needs a hub reload/)).toBeTruthy();
    expect(screen.getByText(/needs a spoke reload/)).toBeTruthy();
  });

  it('reports one class while only one is pending', () => {
    open();

    fireEvent.change(screen.getByLabelText('Spoke log level'), { target: { value: 'warn' } });

    expect(screen.getByText(/1 unsaved/)).toBeTruthy();
    expect(screen.queryByText(/needs a hub reload/)).toBeNull();
    expect(screen.getByText(/needs a spoke reload/)).toBeTruthy();
  });
});

describe('ConfigStackPage — an unsaved edit', () => {
  beforeEach(() => {
    lab.tree = {
      status: 200,
      body: {
        seeded: true,
        entries: [entry({ path: 'stackDefaults.hub.LOG_LEVEL', value: 'debug', default: 'debug' })],
      },
    };
  });

  it('shows what the value was and offers a revert before any save', () => {
    open();

    fireEvent.change(screen.getByLabelText('Log level'), { target: { value: 'warn' } });

    expect(screen.getByText('was debug')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Revert Log level' })).toBeTruthy();
  });

  it('drops the edit on revert and lands back on the saved value', () => {
    open();

    fireEvent.change(screen.getByLabelText('Log level'), { target: { value: 'warn' } });
    fireEvent.click(screen.getByRole('button', { name: 'Revert Log level' }));

    expect(screen.getByLabelText('Log level')).toHaveProperty('value', 'debug');
    expect(screen.queryByText('was debug')).toBeNull();
    expect(screen.getByRole('button', { name: 'Saved' })).toHaveProperty('disabled', true);
  });

  it('keeps the edited knob on screen under the changed-only filter', () => {
    open();

    fireEvent.change(screen.getByLabelText('Log level'), { target: { value: 'warn' } });
    fireEvent.click(screen.getByRole('button', { name: 'changed only' }));

    expect(screen.getByLabelText('Log level')).toBeTruthy();
  });

  it('offers a revert on a port edit too, since every field reads the same draft', () => {
    open();

    fireEvent.change(screen.getByLabelText('Postgres'), { target: { value: '5442' } });

    expect(screen.getByRole('button', { name: 'Revert Postgres' })).toBeTruthy();
  });
});

describe('ConfigStackPage — a successful save', () => {
  const saveWarn = () => {
    fireEvent.change(screen.getByLabelText('Log level'), { target: { value: 'warn' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save config' }));
  };

  beforeEach(() => {
    lab.tree = {
      status: 200,
      body: {
        seeded: true,
        entries: [entry({ path: 'stackDefaults.hub.LOG_LEVEL', value: 'debug', default: 'debug' })],
      },
    };
  });

  it('refreshes the provenance chip without a reload', async () => {
    open();
    expect(screen.queryByText('stack.local.nix')).toBeNull();

    saveWarn();
    lab.tree = {
      status: 200,
      body: {
        seeded: true,
        entries: [
          entry({
            path: 'stackDefaults.hub.LOG_LEVEL',
            value: 'warn',
            default: 'debug',
            definedIn: ['devenv/modules/hub.nix', 'stack.local.nix'],
          }),
        ],
      },
    };
    await act(async () => {
      lab.putOptions?.onSuccess?.({ body: { ok: true, applied: ['stackDefaults.hub.LOG_LEVEL'], rejected: [] } });
    });

    expect(await screen.findByText('stack.local.nix')).toBeTruthy();
  });

  it('says it saved', async () => {
    open();

    saveWarn();
    await act(async () => {
      lab.putOptions?.onSuccess?.({ body: { ok: true, applied: [], rejected: [] } });
    });

    expect(await within(screen.getByRole('status')).findByText(/Config saved/)).toBeTruthy();
  });
});

describe('ConfigStackPage — a branch-only edit', () => {
  it('enables the save and runs the checkout without writing the overlay', () => {
    lab.branchPending = 'other-branch';
    open();

    const save = screen.getByRole('button', { name: 'Save config' });
    expect(save).toHaveProperty('disabled', false);
    fireEvent.click(save);

    expect(lab.checkouts).toEqual(['other-branch']);
    expect(lab.putBody).toBeUndefined();
  });

  it('blocks leaving /config/stack while only a branch checkout is pending', () => {
    lab.branchPending = 'other-branch';
    open();

    expect(lab.blocker?.shouldBlockFn({ current: { pathname: '/config/stack' }, next: { pathname: '/config' } })).toBe(
      true,
    );
    expect(lab.blocker?.enableBeforeUnload).toBe(true);
  });

  it('leaves navigation free with no edit and no pending branch', () => {
    open();

    expect(lab.blocker?.shouldBlockFn({ current: { pathname: '/config/stack' }, next: { pathname: '/config' } })).toBe(
      false,
    );
    expect(lab.blocker?.enableBeforeUnload).toBe(false);
  });

  it('keeps the typed branch when the operator cancels the gate', () => {
    lab.branchPending = 'other-branch';
    lab.blockerStatus = 'blocked';
    lab.cfg = { status: 200, body: stackConfig({ knobs: { hub: [knob({ group: 'Location' })], spoke: [] } }) };
    open();

    const gate = screen.getByRole('dialog', { name: /Leave with unsaved stack config edits/ });
    fireEvent.click(within(gate).getByRole('button', { name: 'Cancel' }));

    expect(lab.blockerResets).toBe(1);
    expect(screen.getByPlaceholderText('master')).toHaveProperty('value', 'other-branch');
  });
});
