// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  IdentityConfigSchema,
  LanConfigSchema,
  OsLayerCacheSchema,
  TelemetryConfigSchema,
  type ConfigTreeEntry,
  type StackConfig,
} from '@/contract';
import { saveBody } from '@/features/config/draft-model';
import { ConfigDraftProvider, useConfigDraft } from '@/lib/config-draft';

const mocks = vi.hoisted(() => ({
  useQuery: vi.fn(),
  refetch: vi.fn(),
  entry: vi.fn<(path: string) => ConfigTreeEntry | undefined>(),
}));
vi.mock('@/lib/api', () => ({
  tsr: {
    getStackConfig: { useQuery: mocks.useQuery },
    putStackConfig: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
  },
}));
vi.mock('@/lib/toast', () => ({ useToast: () => ({ ok: () => {}, error: () => {}, info: () => {} }) }));

import { SEED_BLOCKED_MESSAGE, stackConfigValues, useStackConfigForm } from './use-stack-config-form';

const config = (over: Partial<StackConfig> = {}): StackConfig => ({
  seeded: true,
  knobs: { hub: [], spoke: [] },
  ports: { hub: [], spoke: [] },
  servicePorts: [
    { key: 'postgres', path: 'ports.postgres', group: 'Datastores', label: 'Postgres', value: 5432 },
    { key: 'grafana', path: 'ports.grafana', group: 'Observability', label: 'Grafana', value: 3010, readOnly: true },
  ],
  values: { hub: { LOG_LEVEL: 'debug' }, spoke: { LOG_LEVEL: 'info' } },
  topology: { zones: 1, bridges: 1 },
  slot: 0,
  identity: {
    pg: { user: 'brokkr', password: 'password', db: 'brokkr' },
    orgId: 'org-1',
    redis: { password: 'password' },
    mailpit: { password: 'password' },
  },
  osLayerCache: { originHost: 'assets.local', resolvers: '1.1.1.1' },
  lan: { mode: 'loopback', bindAddress: '', publicHost: '', datastoreAuth: true, expose: false },
  telemetry: { enable: false },
  ...over,
});

const unseeded = () => config({ seeded: false, values: { hub: {}, spoke: {} } });

const setConfig = (body: StackConfig) =>
  mocks.useQuery.mockReturnValue({ data: { status: 200, body }, error: null, refetch: mocks.refetch });

const lastQuery = () => mocks.useQuery.mock.calls.at(-1)?.[0];

const HUB = 'stackDefaults.hub.LOG_LEVEL';

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(QueryClientProvider, { client }, createElement(ConfigDraftProvider, null, children));

const view = () =>
  renderHook(
    () => {
      const draft = useConfigDraft();
      return { form: useStackConfigForm({ entry: mocks.entry }), draft, body: () => saveBody(draft.draft) };
    },
    { wrapper },
  );

describe('useStackConfigForm', () => {
  beforeEach(() => {
    client = new QueryClient();
    mocks.useQuery.mockReset();
    mocks.refetch.mockReset();
    mocks.entry.mockReset();
    setConfig(config());
  });

  afterEach(cleanup);

  it('hydrates every section from the config query', () => {
    const { result } = view();

    expect(result.current.form.text(HUB)).toBe('debug');
    expect(result.current.form.text('stackDefaults.spoke.LOG_LEVEL')).toBe('info');
    expect(result.current.form.text('identity.orgId')).toBe('org-1');
    expect(result.current.form.text('osLayerCache.originHost')).toBe('assets.local');
    expect(result.current.form.dirty).toBe(false);
  });

  it('hydrates only the editable service ports', () => {
    const values = stackConfigValues(config());

    expect(values['ports.postgres']).toBe('5432');
    expect('ports.grafana' in values).toBe(false);
  });

  it('reports the catalog and load error from the query', () => {
    const { result } = view();
    expect(result.current.form.catalog?.topology).toEqual({ zones: 1, bridges: 1 });
    expect(result.current.form.error).toBeNull();

    cleanup();
    mocks.useQuery.mockReturnValue({ data: undefined, error: new Error('boom'), refetch: mocks.refetch });
    const failed = view();

    expect(failed.result.current.form.catalog).toBeNull();
    expect(failed.result.current.form.error).toBe('boom');
    expect(failed.result.current.form.seedFailed).toBe(false);
  });

  it('writes an edit through the shared draft', () => {
    const { result } = view();

    act(() => result.current.form.set(HUB, 'trace'));

    expect(result.current.draft.draft).toEqual({ [HUB]: 'trace' });
    expect(result.current.form.dirty).toBe(true);
  });

  it('does not clobber a dirty form when a refetch delivers a fresh response', () => {
    const { result, rerender } = view();

    act(() => result.current.form.set(HUB, 'trace'));
    act(() => setConfig(config({ values: { hub: { LOG_LEVEL: 'other' }, spoke: {} } })));
    rerender();

    expect(result.current.form.text(HUB)).toBe('trace');
  });

  it('rehydrates from the latest body once the draft clears', () => {
    const { result, rerender } = view();

    act(() => result.current.form.set(HUB, 'trace'));
    act(() => setConfig(config({ values: { hub: { LOG_LEVEL: 'server-normalized' }, spoke: {} } })));
    rerender();
    act(() => result.current.draft.clear(HUB));

    expect(result.current.form.text(HUB)).toBe('server-normalized');
  });

  it('drops an edit that types the loaded value back', () => {
    const { result } = view();

    act(() => result.current.form.set(HUB, 'warn'));
    act(() => result.current.form.set(HUB, 'debug'));

    expect(result.current.form.dirty).toBe(false);
    expect(result.current.body().entries).toEqual({});
  });

  it('collects every edited section into the save body', () => {
    const { result } = view();

    act(() => {
      result.current.form.set('stackDefaults.spoke.PORT', '8001');
      result.current.form.set('ports.postgres', '6000');
      result.current.form.set('identity.orgId', 'org-2');
      result.current.form.set('osLayerCache.resolvers', '8.8.8.8');
      result.current.form.set('lan.mode', 'direct');
      result.current.form.set('telemetry.enable', 'true');
    });

    expect(result.current.form.dirty).toBe(true);
    expect(result.current.body()).toEqual({
      entries: {
        'stackDefaults.spoke.PORT': '8001',
        'ports.postgres': '6000',
        'identity.orgId': 'org-2',
        'osLayerCache.resolvers': '8.8.8.8',
        'lan.mode': 'direct',
        'telemetry.enable': 'true',
      },
    });
  });

  it('reads the network posture back out of the loaded body', () => {
    setConfig(
      config({ lan: { mode: 'fronted', bindAddress: '10.0.0.4', publicHost: '', datastoreAuth: false, expose: true } }),
    );
    const { result } = view();

    expect(result.current.form.text('lan.mode')).toBe('fronted');
    expect(result.current.form.text('lan.bindAddress')).toBe('10.0.0.4');
    expect(result.current.form.flag('lan.datastoreAuth')).toBe(false);
    expect(result.current.form.flag('lan.expose')).toBe(true);
    expect(result.current.body().entries).toEqual({});
  });

  it('shows the declared default for a pending revert', () => {
    mocks.entry.mockImplementation((path) =>
      path === 'identity.pg.user'
        ? {
            path,
            label: 'Postgres user',
            group: 'Identity',
            description: 'd',
            value: 'alice',
            default: 'brokkr',
            definedIn: [],
            secret: false,
            overridden: true,
            writable: true,
            kind: 'text',
            choices: [],
            danger: false,
            applyClass: 'datastore-reset',
          }
        : undefined,
    );
    setConfig(config({ identity: { ...config().identity, pg: { user: 'alice', password: 'p', db: 'brokkr' } } }));
    const { result } = view();

    act(() => result.current.form.set('identity.pg.user', null));

    expect(result.current.form.text('identity.pg.user')).toBe('brokkr');
    expect(result.current.body().entries).toEqual({ 'identity.pg.user': null });
  });

  it('clamps the stack slot to 0–46 and sends it in its own field', () => {
    const { result } = view();
    expect(result.current.form.slot).toBe(0);

    act(() => result.current.form.setSlot(3));
    expect(result.current.form.dirty).toBe(true);
    expect(result.current.body()).toEqual({ entries: {}, slot: 3 });

    act(() => result.current.form.setSlot(99));
    expect(result.current.form.slot).toBe(46);

    act(() => result.current.form.setSlot(-1));
    expect(result.current.form.slot).toBe(0);
    expect(result.current.form.dirty).toBe(false);
  });

  it('offers no instance-count control at all, because nothing consumed the number', () => {
    const { result } = view();

    expect('setCount' in result.current.form).toBe(false);
    expect('counts' in result.current.form).toBe(false);
  });

  it('sends every edited port and lets the server name the ones it refuses', () => {
    const { result } = view();

    act(() => {
      result.current.form.set('ports.postgres', '');
      result.current.form.set('ports.redis', '70000');
      result.current.form.set('ports.nginx', '8080');
    });

    expect(result.current.body().entries).toEqual({
      'ports.postgres': '',
      'ports.redis': '70000',
      'ports.nginx': '8080',
    });
  });

  it('sends nothing at all when the form matches what it loaded', () => {
    const { result } = view();

    expect(result.current.body().entries).toEqual({});
  });

  it('polls for a live config only while the seed has failed', () => {
    const { rerender } = view();
    expect(lastQuery()).toEqual({ queryKey: ['stack-config'], refetchInterval: false });

    act(() => setConfig(unseeded()));
    rerender();
    expect(lastQuery()).toEqual({ queryKey: ['stack-config'], refetchInterval: 5000 });

    act(() => setConfig(config()));
    rerender();
    expect(lastQuery()).toEqual({ queryKey: ['stack-config'], refetchInterval: false });
  });

  it('blocks the save only once an unseeded form has been edited', () => {
    setConfig(unseeded());
    const { result } = view();
    expect(result.current.form.seedFailed).toBe(true);
    expect(result.current.form.saveBlocked).toBe(false);

    act(() => result.current.form.set(HUB, 'warn'));

    expect(result.current.form.saveBlocked).toBe(true);
  });

  it('adopts the seeded body over a pending edit built on bare defaults', () => {
    setConfig(unseeded());
    const { result, rerender } = view();

    act(() => result.current.form.set(HUB, 'warn'));
    expect(result.current.form.dirty).toBe(true);

    act(() => setConfig(config()));
    rerender();

    expect(result.current.form.text(HUB)).toBe('debug');
    expect(result.current.form.dirty).toBe(false);
    expect(result.current.form.saveBlocked).toBe(false);
  });

  it('clears a stale refusal when the seeded body is adopted', () => {
    setConfig(unseeded());
    const { result, rerender } = view();

    act(() => result.current.form.set(HUB, 'warn'));
    act(() => result.current.form.markSaveRefused());
    expect(result.current.form.saveError).toBe(SEED_BLOCKED_MESSAGE);

    act(() => setConfig(config()));
    rerender();

    expect(result.current.form.saveError).toBeNull();
  });

  it('re-arms the adopt for a second unseeded window in one mount', () => {
    const { result, rerender } = view();

    act(() => setConfig(unseeded()));
    rerender();
    expect(result.current.form.text(HUB)).toBe('');

    act(() => result.current.form.set(HUB, 'warn'));
    act(() => setConfig(config()));
    rerender();

    expect(result.current.form.text(HUB)).toBe('debug');
  });

  it('keeps a dirty edit when another unseeded response arrives', () => {
    setConfig(unseeded());
    const { result, rerender } = view();

    act(() => result.current.form.set(HUB, 'warn'));
    act(() => setConfig(unseeded()));
    rerender();

    expect(result.current.form.text(HUB)).toBe('warn');
    expect(result.current.form.dirty).toBe(true);
  });

  it('keeps an edit made on seeded values through an unseeded window', () => {
    const { result, rerender } = view();

    act(() => result.current.form.set(HUB, 'warn'));
    act(() => setConfig(unseeded()));
    rerender();
    act(() => setConfig(config()));
    rerender();

    expect(result.current.form.text(HUB)).toBe('warn');
  });

  it('surfaces a thrown save failure and falls back to a generic reason', () => {
    const { result } = view();

    act(() => result.current.form.markSaveFailed({ status: 503, body: { error: 'stack overlay state is unknown' } }));
    expect(result.current.form.saveError).toBe('stack overlay state is unknown');

    act(() => result.current.form.markSaveFailed(undefined));
    expect(result.current.form.saveError).toBe('saving the stack config failed');
  });

  it('clears the last failure on a successful save', () => {
    const { result } = view();

    act(() => result.current.form.markSaveFailed(new Error('boom')));
    expect(result.current.form.saveError).toBe('boom');

    act(() => result.current.form.markSaved());

    expect(result.current.form.saveError).toBeNull();
  });
});

function leafPaths(shape: z.ZodRawShape, prefix: string): string[] {
  return Object.entries(shape).flatMap(([key, field]) => {
    const path = `${prefix}.${key}`;
    const inner = field instanceof z.ZodObject ? (field.shape as z.ZodRawShape) : undefined;
    return inner === undefined ? [path] : leafPaths(inner, path);
  });
}

describe('every config leaf reaches the form', () => {
  beforeEach(() => {
    client = new QueryClient();
    mocks.useQuery.mockReset();
    setConfig(config());
  });

  afterEach(cleanup);

  it('loads a value for every schema leaf, so each has something to differ from', () => {
    const declared = [
      ...leafPaths(LanConfigSchema.shape as z.ZodRawShape, 'lan'),
      ...leafPaths(IdentityConfigSchema.shape as z.ZodRawShape, 'identity'),
      ...leafPaths(OsLayerCacheSchema.shape as z.ZodRawShape, 'osLayerCache'),
      ...leafPaths(TelemetryConfigSchema.shape as z.ZodRawShape, 'telemetry'),
    ];
    const values = stackConfigValues(config());

    expect(declared.filter((path) => !(path in values))).toEqual([]);
  });

  it.each([
    ['lan.mode', 'fronted'],
    ['lan.bindAddress', '10.0.0.4'],
    ['lan.publicHost', 'dev-box.local'],
    ['lan.datastoreAuth', 'false'],
    ['lan.expose', 'true'],
  ])('sends %s', (path, value) => {
    const { result } = view();

    act(() => result.current.form.set(path, value));

    expect(result.current.body().entries).toEqual({ [path]: value });
  });
});
