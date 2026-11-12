// the dashboard keeps its placeholder until a plugin fills dashboard-widget.
// the filled case loads a hello-world fixture through the real registry, not through the operator file.
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted((): { registry: PluginRegistry } => ({
  registry: { slots: new Map(), routes: new Map(), publicRoutes: [] },
}));

const helloWorld = vi.hoisted(() => ({
  frontend: vi.fn(async () => ({
    slots: {
      'dashboard-widget': [
        { component: ({ pluginId }: { pluginId: string }) => `greetings from ${pluginId}`, label: 'Greetings' },
      ],
    },
  })),
}));

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  createFileRoute: () => (options: unknown) => options,
}));

vi.mock('@repo/api-client', () => ({
  createApiClient: () => ({
    getEnabledPlugins: async () => ({
      status: 200,
      body: { pluginIds: ['hello-world'], frontendKinds: { 'hello-world': 'bundled' } },
    }),
    getPluginHostContext: async () => ({ status: 200, body: { isInstanceOperator: false } }),
  }),
}));

vi.mock('@hydrahost/plugins-config/frontend', () => ({
  default: [{ plugin: { id: 'hello-world', version: '0.1.0', frontend: helloWorld.frontend } }],
}));

vi.mock('~/plugin-host/plugin-registry-provider', () => ({
  usePluginRegistry: () => state.registry,
}));

import { loadPluginRegistry, type PluginRegistry } from '~/plugin-host/registry';

import { DashboardPage } from './dashboard';

beforeEach(() => {
  state.registry = { slots: new Map(), routes: new Map(), publicRoutes: [] };
  helloWorld.frontend.mockClear();
});

describe('DashboardPage', () => {
  it('keeps the placeholder when no plugin fills the widget slot', () => {
    render(<DashboardPage />);

    expect(screen.getByText('Coming soon.')).toBeInTheDocument();
  });

  it('hands the whole slot to a replacing plugin, with no core grid or placeholder', () => {
    state.registry = {
      slots: new Map([
        ['dashboard-widget', [{ pluginId: 'other', contribution: { component: () => 'other widget' } }]],
      ]),
      routes: new Map(),
      publicRoutes: [],
      regions: new Map([
        [
          'dashboard-widget',
          {
            pluginId: 'dash',
            region: ({ contributions }: { contributions: readonly unknown[] }) =>
              `replaced dashboard with ${contributions.length} widget`,
          },
        ],
      ]),
    };

    const { container } = render(<DashboardPage />);

    expect(screen.getByText('replaced dashboard with 1 widget')).toBeInTheDocument();
    expect(screen.queryByText('other widget')).toBeNull();
    expect(screen.queryByText('Coming soon.')).toBeNull();
    expect(container.querySelector('.grid')).toBeNull();
  });

  it('renders the hello-world widget under its label from a loaded registry', async () => {
    state.registry = await loadPluginRegistry(() => false);

    render(<DashboardPage />);

    expect(helloWorld.frontend).toHaveBeenCalledOnce();
    expect(screen.getByText('Greetings')).toBeInTheDocument();
    expect(screen.getByText('greetings from hello-world')).toBeInTheDocument();
    expect(screen.queryByText('Coming soon.')).toBeNull();
  });
});
