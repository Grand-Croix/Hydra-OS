// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ConfigTreeEntry } from '@/contract';

const { lab } = vi.hoisted(() => ({ lab: { tree: undefined as { status: number; body: unknown } | undefined } }));

vi.mock('@/lib/api', () => ({
  tsr: { getConfigTree: { useQuery: () => ({ data: lab.tree, error: undefined }) } },
}));
vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => () => ({}),
  Link: ({
    to,
    hash,
    children,
    'aria-label': ariaLabel,
  }: {
    to: string;
    hash?: string;
    children: React.ReactNode;
    'aria-label'?: string;
  }) => (
    <a href={hash ? `${to}#${hash}` : to} aria-label={ariaLabel}>
      {children}
    </a>
  ),
}));
vi.mock('@/components/config/api-token-card', () => ({ ApiTokenCard: () => null }));

import { ConfigOverview } from './overview-page';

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

const tree = (entries: ConfigTreeEntry[], seeded = true) => ({ status: 200, body: { seeded, entries } });

afterEach(cleanup);

describe('ConfigOverview', () => {
  beforeEach(() => {
    lab.tree = undefined;
  });

  it('lists a changed knob with what it was and what it is now', () => {
    lab.tree = tree([
      entry({
        path: 'stackDefaults.hub.LOG_LEVEL',
        label: 'Log level',
        value: 'warn',
        default: 'debug',
        definedIn: ['stack.local.nix'],
      }),
    ]);
    render(<ConfigOverview />);

    expect(screen.getByText('Log level')).toBeTruthy();
    expect(screen.getByText('debug → warn')).toBeTruthy();
  });

  it('links a changed knob to the page that owns it, at its own anchor', () => {
    lab.tree = tree([entry({ path: 'ports.postgres', value: '5442', default: '5432' })]);
    render(<ConfigOverview />);

    expect(screen.getByRole('link', { name: 'Open Label' }).getAttribute('href')).toBe(
      '/config/stack#cfg-ports-postgres',
    );
  });

  it('names each open link after the knob it opens', () => {
    lab.tree = tree([
      entry({ path: 'ports.postgres', label: 'Postgres port', value: '5442', default: '5432' }),
      entry({ path: 'stackDefaults.hub.LOG_LEVEL', label: 'Log level', value: 'warn', default: 'debug' }),
    ]);
    render(<ConfigOverview />);

    expect(screen.getByRole('link', { name: 'Open Postgres port' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open Log level' })).toBeTruthy();
  });

  it('links a fleet knob to the section its page renders, since the fleet page has no per-knob rows', () => {
    lab.tree = tree([entry({ path: 'fleet.network.cidr', value: '10.0.0.0/24', default: '192.168.200.0/24' })]);
    render(<ConfigOverview />);

    expect(screen.getByRole('link', { name: 'Open Label' }).getAttribute('href')).toBe('/config/fleet#NETWORK');
  });

  it('links a zone knob to the zone section', () => {
    lab.tree = tree([entry({ path: 'fleet.zones."sim-zone".bridges', value: '2', default: '1' })]);
    render(<ConfigOverview />);

    expect(screen.getByRole('link', { name: 'Open Label' }).getAttribute('href')).toBe('/config/zones#ZONES');
  });

  it('offers no link for fleet.autoStart, which the advanced page lists instead', () => {
    lab.tree = tree([entry({ path: 'fleet.autoStart', value: 'false', default: 'true' })]);
    render(<ConfigOverview />);

    expect(screen.queryByRole('link', { name: 'open →' })).toBeNull();
  });

  it('leaves a knob at its default off the list', () => {
    lab.tree = tree([entry({ path: 'stackDefaults.hub.LOG_LEVEL' })]);
    render(<ConfigOverview />);

    expect(screen.getByText('nothing overridden — this stack runs the declared defaults')).toBeTruthy();
  });

  it('never prints a secret, even when it is the thing that changed', () => {
    lab.tree = tree([entry({ path: 'identity.pg.password', value: 'hunter2', default: 'password', secret: true })]);
    render(<ConfigOverview />);

    expect(screen.queryByText(/hunter2/)).toBeNull();
    expect(screen.getByText('***')).toBeTruthy();
  });

  it('names the variable holding a pinned knob rather than the overlay', () => {
    lab.tree = tree([
      entry({
        path: 'stackDefaults.hub.LOG_LEVEL',
        value: 'warn',
        default: 'debug',
        pinnedBy: 'BROKKR_LOG',
        definedIn: ['stack.local.nix'],
      }),
    ]);
    render(<ConfigOverview />);

    expect(screen.getAllByText('$BROKKR_LOG').length).toBeGreaterThan(0);
  });

  it('says the seed failed rather than presenting bare defaults as config', () => {
    lab.tree = tree([], false);
    render(<ConfigOverview />);

    expect(screen.getByText(/Saving is blocked/)).toBeTruthy();
  });
});
