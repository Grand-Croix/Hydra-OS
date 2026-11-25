// The frontend module of the hello-world plugin on a hub-shaped memory router: compilePluginRoutes mounts its real
// route table, and fetch is stubbed for the greetings endpoint of the plugin.
import type { AnyRouter } from '@tanstack/react-router';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import helloWorld from '../../../../../packages/plugins/hello-world/frontend/index';
import { compilePluginRoutes } from '../compile-plugin-routes';

import { createHost, createHostRouter, createQueryClient, renderRouter } from './fixtures/route-table-plugin';

const aboutModule = vi.hoisted(() => ({ loads: 0 }));

vi.mock('~/components/boot-screen', () => ({ BootScreen: () => 'booting' }));
vi.mock('../../../../../packages/plugins/hello-world/frontend/pages/about', async (importOriginal) => {
  aboutModule.loads += 1;
  return importOriginal();
});

const MOUNT = '/plugins/hello-world';
const GREETINGS = [
  { id: '0b9f6f0e-3f1c-4a52-9a53-0d6d6f1f2a01', message: 'hello, world', createdAt: '2026-01-01T00:00:00.000Z' },
];

const greetingsGate: { wait: Promise<void> | undefined } = { wait: undefined };
const fetchStub = vi.fn(async () => {
  await greetingsGate.wait;
  return new Response(JSON.stringify(GREETINGS), { status: 200, headers: { 'content-type': 'application/json' } });
});

function start(href: string): AnyRouter {
  if (!helloWorld.routes) throw new Error('the hello-world frontend has no route table');
  const queryClient = createQueryClient();
  const host = createHost();
  const compiled = compilePluginRoutes({
    pluginId: 'hello-world',
    routes: helloWorld.routes,
    getParentRoute: () => host.appRoute,
    canAccess: () => true,
    canEnter: () => true,
  });
  if ('problems' in compiled) throw new Error(compiled.problems.join('; '));
  host.appRoute.addChildren([host.splatRoute, compiled.route]);
  const router = createHostRouter(host, href, queryClient);
  renderRouter(router, queryClient);
  return router;
}

beforeEach(() => {
  greetingsGate.wait = undefined;
  fetchStub.mockClear();
  vi.stubGlobal('fetch', fetchStub);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the hello-world route table on the host', () => {
  it('renders the overview only after its loader has the greetings', async () => {
    let release = () => {};
    greetingsGate.wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    start(MOUNT);

    expect(await screen.findByText('booting')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Greetings' })).not.toBeInTheDocument();
    release();

    expect(await screen.findByText('hello, world')).toBeInTheDocument();
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(fetchStub).toHaveBeenCalledWith('/api/v1/plugins/hello-world/greetings', expect.anything());
  });

  it('loads the about page module when the user follows the About link', async () => {
    const router = start(MOUNT);
    expect(await screen.findByText('hello, world')).toBeInTheDocument();
    expect(aboutModule.loads).toBe(0);

    fireEvent.click(screen.getByRole('link', { name: 'About' }));

    expect(await screen.findByRole('heading', { name: 'About this plugin' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`${MOUNT}/about`);
    expect(aboutModule.loads).toBe(1);
  });

  it('renders a topic inside the topics layout on a deep link', async () => {
    const router = start(`${MOUNT}/topics/routing`);

    expect(await screen.findByRole('heading', { name: 'Routing' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Layout clicks: 0' })).toBeInTheDocument();
    expect(router.state.matches.map((match) => match.routeId)).toEqual([
      '__root__',
      '/_app',
      '/_app/plugins/hello-world',
      '/_app/plugins/hello-world/topics',
      '/_app/plugins/hello-world/topics/$topic',
    ]);
  });

  it('keeps the topics layout mounted when the user moves to a second topic', async () => {
    start(`${MOUNT}/topics/routing`);
    const counter = await screen.findByRole('button', { name: 'Layout clicks: 0' });
    fireEvent.click(counter);
    expect(counter).toHaveTextContent('Layout clicks: 1');

    fireEvent.click(screen.getByRole('link', { name: 'Loaders' }));

    expect(await screen.findByRole('heading', { name: 'Loaders' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Routing' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Layout clicks: 1' })).toBe(counter);
  });

  it('shows the topics index below the layout when no topic is open', async () => {
    start(`${MOUNT}/topics`);

    expect(await screen.findByText('Pick a topic.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Layout clicks: 0' })).toBeInTheDocument();
  });

  it('renders the overview as the root route page, where no loader runs', async () => {
    const Page = helloWorld.rootRoute?.component;
    if (!Page) throw new Error('the hello-world frontend has no root route');
    const queryClient = createQueryClient();
    const router = createHostRouter(
      createHost(() => <Page pluginId="hello-world" splat="" />),
      MOUNT,
      queryClient,
    );
    renderRouter(router, queryClient);

    expect(await screen.findByText('hello, world')).toBeInTheDocument();
    await waitFor(() => expect(fetchStub).toHaveBeenCalledTimes(1));
  });
});
