// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect, useState, type ComponentType } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

type SaveOpts = { onSuccess: (res: { body: { rejected: unknown[] } }) => void };

const { saves } = vi.hoisted(() => {
  const saves: SaveOpts[] = [];
  return { saves };
});

const { tree } = vi.hoisted(() => ({
  tree: {
    seeded: true,
    entries: [
      {
        path: 'stackDefaults.hub.LOG_LEVEL',
        label: 'Log level',
        group: 'Logging',
        description: 'How much the hub logs.',
        value: 'debug',
        default: 'debug',
        definedIn: [],
        secret: false,
        overridden: false,
        writable: true,
        kind: 'text',
        choices: [],
        danger: false,
        applyClass: 'reload-hub',
      },
    ],
  },
}));

vi.mock('@/lib/api', () => ({
  tsr: {
    getConfigTree: { useQuery: () => ({ data: { status: 200, body: tree } }) },
    putStackConfig: {
      useMutation: () => ({
        isPending: false,
        mutate: (_vars: unknown, opts: SaveOpts) => {
          saves.push(opts);
        },
      }),
    },
  },
}));
vi.mock('@/lib/toast', () => ({ useToast: () => ({ ok: () => {}, error: () => {}, info: () => {} }) }));

import { ConfigField } from '@/components/config/config-field';
import { ConfigDraftProvider, useConfigDraft } from './config-draft';

const PATH = 'stackDefaults.hub.LOG_LEVEL';
const STACK = '/config/stack';
const OVERVIEW = '/config';
const FLEET = '/config/fleet';

function StackPage() {
  const { draft, dirtyDomain, set, persist } = useConfigDraft();
  return (
    <>
      <button type="button" onClick={() => set(PATH, 'warn')}>
        Edit
      </button>
      <button type="button" onClick={() => void persist()}>
        Save
      </button>
      <output aria-label="draft">{JSON.stringify(draft)}</output>
      <output aria-label="dirty domain">{dirtyDomain ?? 'none'}</output>
      <ConfigField path={PATH} label="Log level" tag="LOG_LEVEL">
        {({ disabled, id }) => <input id={id} readOnly disabled={disabled} value="debug" />}
      </ConfigField>
    </>
  );
}

function ReadOnlyPage() {
  const { draft } = useConfigDraft();
  return <output aria-label="draft">{JSON.stringify(draft)}</output>;
}

function StructuredPage() {
  const { dirtyDomain, setStructuredDirty } = useConfigDraft();
  useEffect(() => setStructuredDirty('fleet', true), [setStructuredDirty]);
  return <output aria-label="dirty domain">{dirtyDomain ?? 'none'}</output>;
}

const PAGES: Record<string, ComponentType> = { [STACK]: StackPage, [FLEET]: StructuredPage };

function Layout({ pathname }: { pathname: string }) {
  const [client] = useState(() => new QueryClient());
  const Page = PAGES[pathname] ?? ReadOnlyPage;
  return (
    <QueryClientProvider client={client}>
      <ConfigDraftProvider scope={pathname}>
        <Page />
      </ConfigDraftProvider>
    </QueryClientProvider>
  );
}

const draftText = () => screen.getByLabelText('draft').textContent;

afterEach(() => {
  cleanup();
  saves.length = 0;
});

describe('ConfigDraftProvider', () => {
  it('drops a left page draft for good, even when the page visited between never writes to the store', () => {
    const view = render(<Layout pathname={STACK} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('button', { name: 'Revert Log level' })).toBeTruthy();

    view.rerender(<Layout pathname={OVERVIEW} />);
    expect(draftText()).toBe('{}');

    view.rerender(<Layout pathname={STACK} />);

    expect(draftText()).toBe('{}');
    expect(screen.getByLabelText('dirty domain').textContent).toBe('none');
    expect(screen.queryByRole('button', { name: /^Revert / })).toBeNull();
    expect(screen.queryByText(/^was /)).toBeNull();
  });

  it('keeps what the next page writes while it mounts', () => {
    const view = render(<Layout pathname={STACK} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    view.rerender(<Layout pathname={FLEET} />);

    expect(screen.getByLabelText('dirty domain').textContent).toBe('fleet');
  });

  it('keeps a draft across re-renders of the same page', () => {
    const view = render(<Layout pathname={STACK} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    view.rerender(<Layout pathname={STACK} />);

    expect(draftText()).toBe(JSON.stringify({ [PATH]: 'warn' }));
    expect(screen.getByLabelText('dirty domain').textContent).toBe('stack');
    expect(screen.getByRole('button', { name: 'Revert Log level' })).toBeTruthy();
    expect(screen.getByText('was debug')).toBeTruthy();
  });

  it('keeps the arriving page structured flag when a save from the left page lands after the leave', async () => {
    const view = render(<Layout pathname={STACK} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(saves).toHaveLength(1);

    view.rerender(<Layout pathname={FLEET} />);
    expect(screen.getByLabelText('dirty domain').textContent).toBe('fleet');

    await act(async () => {
      saves[0]?.onSuccess({ body: { rejected: [] } });
      await Promise.resolve();
    });

    expect(screen.getByLabelText('dirty domain').textContent).toBe('fleet');
  });
});
