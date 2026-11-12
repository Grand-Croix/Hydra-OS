// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ConfigTreeEntry } from '@/contract';

const { lab } = vi.hoisted(() => ({ lab: { entries: [] as ConfigTreeEntry[] } }));

vi.mock('@/lib/api', () => ({
  tsr: {
    getConfigTree: { useQuery: () => ({ data: { status: 200, body: { seeded: true, entries: lab.entries } } }) },
    putStackConfig: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
  },
}));
vi.mock('@/lib/toast', () => ({ useToast: () => ({ ok: () => {}, error: () => {}, info: () => {} }) }));

import { ConfigDraftProvider, useConfigDraft } from '@/lib/config-draft';
import { ChangedOnlyContext, ConfigField } from './config-field';

afterEach(cleanup);

const PATH = 'stackDefaults.spoke.HTTPS_DOWNLOAD_TIMEOUT';

const entry = (over: Partial<ConfigTreeEntry> = {}): ConfigTreeEntry => {
  const base: ConfigTreeEntry = {
    path: PATH,
    label: 'Download timeout',
    group: 'ISO download',
    description: 'Whole-transfer deadline for each discovery image.',
    value: '3600',
    default: '3600',
    definedIn: [],
    secret: false,
    overridden: false,
    writable: true,
    kind: 'text',
    choices: [],
    danger: false,
    applyClass: 'reload-spoke',
    ...over,
  };
  return { ...base, overridden: over.overridden ?? base.value !== base.default };
};

function Edit({ value }: { value: string }) {
  const { set } = useConfigDraft();
  useEffect(() => set(PATH, value), [set, value]);
  return null;
}

function DraftProbe() {
  const { draft } = useConfigDraft();
  return <output aria-label="draft">{JSON.stringify(draft)}</output>;
}

function field(e: ConfigTreeEntry | undefined, opts: { danger?: boolean; edit?: string; changedOnly?: boolean } = {}) {
  lab.entries = e ? [e] : [];
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ConfigDraftProvider>
        {opts.edit !== undefined && <Edit value={opts.edit} />}
        <DraftProbe />
        <ChangedOnlyContext.Provider value={opts.changedOnly ?? false}>
          <ConfigField path={PATH} label="Download timeout (s)" tag="HTTPS_DOWNLOAD_TIMEOUT" danger={opts.danger}>
            {({ disabled, id }) => <input id={id} readOnly disabled={disabled} value={e?.value ?? ''} />}
          </ConfigField>
        </ChangedOnlyContext.Provider>
      </ConfigDraftProvider>
    </QueryClientProvider>,
  );
}

const draftText = () => screen.getByLabelText('draft').textContent;

describe('ConfigField', () => {
  it('shows what the value was, so the change is readable without leaving the row', () => {
    field(entry({ value: '900', default: '3600', definedIn: ['stack.local.nix'] }));

    expect(screen.getByText('was 3600')).toBeTruthy();
    expect(screen.getByText('stack.local.nix')).toBeTruthy();
  });

  it('offers no revert on a knob sitting at its default', () => {
    field(entry());

    expect(screen.queryByRole('button', { name: /^Revert / })).toBeNull();
    expect(screen.queryByText(/^was /)).toBeNull();
  });

  it('drafts a revert to the value nix declares rather than a blank field', () => {
    field(entry({ value: '900', default: '3600' }));

    fireEvent.click(screen.getByRole('button', { name: /^Revert / }));

    expect(draftText()).toBe(JSON.stringify({ [PATH]: null }));
    expect(screen.getByText('was 900')).toBeTruthy();
  });

  it('drops an unsaved edit on revert instead of drafting a revert of the saved value', () => {
    field(entry({ value: '900', default: '3600' }), { edit: '1200' });

    fireEvent.click(screen.getByRole('button', { name: /^Revert / }));

    expect(draftText()).toBe('{}');
  });

  it('refuses to offer a revert when Nix declares no value to revert to', () => {
    field(entry({ value: '/checkouts/boss', default: '' }));

    expect(screen.queryByRole('button', { name: /^Revert / })).toBeNull();
  });

  it('disables the control and names the variable when a pin holds the path', () => {
    field(entry({ value: 'false', default: 'true', pinnedBy: 'BROKKR_HTTPS_VERIFY' }));

    expect(screen.getByRole('textbox')).toHaveProperty('disabled', true);
    expect(screen.getByText('unset BROKKR_HTTPS_VERIFY to edit this here')).toBeTruthy();
  });

  it('marks a danger knob and a changed knob at the same time', () => {
    const { container } = field(entry({ value: 'false', default: 'true' }), { danger: true });

    expect(screen.getByText('⚠')).toBeTruthy();
    expect(container.querySelector('.bg-accent')).toBeTruthy();
  });

  it('leaves a secret undetermined rather than calling it unchanged', () => {
    field(entry({ value: '***', default: '***', secret: true }));

    expect(screen.getByText('secret')).toBeTruthy();
    expect(screen.queryByText(/^was /)).toBeNull();
  });

  it('marks an unsaved edit and names the saved value before any save has happened', () => {
    const { container } = field(entry(), { edit: '900' });

    expect(container.querySelector('.bg-accent')).toBeTruthy();
    expect(screen.getByText('was 3600')).toBeTruthy();
  });

  it('stays visible under the changed-only filter while it holds an unsaved edit', () => {
    field(entry(), { edit: '900', changedOnly: true });

    expect(screen.getByRole('textbox')).toBeTruthy();
  });

  it('hides under the changed-only filter while it sits on its default', () => {
    field(entry(), { changedOnly: true });

    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('anchors on the path, so a deep link and the field agree', () => {
    const { container } = field(entry());

    expect(container.querySelector('#cfg-stackDefaults-spoke-HTTPS_DOWNLOAD_TIMEOUT')).toBeTruthy();
  });

  it('says so when the config model does not declare the path at all', () => {
    field(undefined);

    expect(screen.getByTitle(/is not in the config model/)).toBeTruthy();
  });
});
