// Proves each retired tenant URL under /dcim/bridges answers with a redirect to /dcim/zctrls and
// that the query string and the hash survive the hop, so bookmarked lists and tab anchors still land.
import { activeListingTab } from '@repo/domain-ui/components/listing-tabs';
import { isUrlActive } from '@repo/ui/lib/nav';
import { QueryClient } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  isNotFound,
  Outlet,
  type AnyRoute,
  type ParsedLocation,
} from '@tanstack/react-router';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { preloadRouteChunks } from '~/test/preload-route-chunks';

import { ZONE_GROUP_TABS } from '~/lib/listing-tabs';
import { Route as RetiredSplatRoute } from '~/routes/_app/dcim/bridges/$';
import { redirectRetiredZctrlPath } from '~/routes/_app/dcim/bridges/-retired-redirect';
import { Route as RetiredIndexRoute } from '~/routes/_app/dcim/bridges/index';

const rootRoute = createRootRoute({ component: Outlet });

// Mounts the two retired handlers under a bare root, the way routeTree.gen.ts nests them.
Object.assign(RetiredIndexRoute.options, {
  id: '/dcim/bridges/',
  path: '/dcim/bridges/',
  getParentRoute: () => rootRoute,
});
Object.assign(RetiredSplatRoute.options, {
  id: '/dcim/bridges/$',
  path: '/dcim/bridges/$',
  getParentRoute: () => rootRoute,
});
const routeTree = rootRoute.addChildren([RetiredIndexRoute, RetiredSplatRoute]);

beforeAll(async () => {
  window.scrollTo = vi.fn();
  await preloadRouteChunks(RetiredIndexRoute as AnyRoute, RetiredSplatRoute as AnyRoute);
}, 60_000);

// `router.load()` follows a `beforeLoad` redirect itself, so the assertion is on where it landed:
// the retired path must no longer be the location, and the new path must carry the search and hash.
async function redirectAt(path: string) {
  const router = createRouter({
    routeTree,
    context: { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  const seen: string[] = [];
  router.subscribe('onResolved', ({ toLocation }) => seen.push(toLocation.href));
  await router.load();
  return seen.at(-1) ?? router.state.location.href;
}

describe('retired /dcim/bridges URLs', () => {
  it.each([
    ['/dcim/bridges', '/dcim/zctrls'],
    ['/dcim/bridges/', '/dcim/zctrls'],
    ['/dcim/bridges/abc', '/dcim/zctrls/abc'],
    ['/dcim/bridges/abc/interfaces', '/dcim/zctrls/abc/interfaces'],
    ['/dcim/bridges/abc/netplan', '/dcim/zctrls/abc/netplan'],
    ['/dcim/Bridges', '/dcim/zctrls'],
    ['/DCIM/BRIDGES/AbC/interfaces', '/dcim/zctrls/AbC/interfaces'],
  ])('sends %s to %s', async (from, to) => {
    expect(await redirectAt(from)).toBe(to);
  });

  it('keeps the query string and the hash', async () => {
    expect(await redirectAt('/dcim/bridges?page=2&filters=zone%3Aeq%3AAndromeda#interfaces')).toBe(
      '/dcim/zctrls?page=2&filters=zone%3Aeq%3AAndromeda#interfaces',
    );
  });

  it('keeps the query string and the hash on a sub-route', async () => {
    expect(await redirectAt('/dcim/bridges/abc/interfaces?tab=mac#top')).toBe(
      '/dcim/zctrls/abc/interfaces?tab=mac#top',
    );
  });

  it('keeps the case of the tail, the query string and the hash on a mixed-case URL', async () => {
    expect(await redirectAt('/dcim/Bridges/AbC/Net?Tab=Mac#Eth0')).toBe('/dcim/zctrls/AbC/Net?Tab=Mac#Eth0');
  });

  // Without a match the redirect would point at its own location and the router would stop on
  // its "Too many redirects" error page, so a mixed-case URL has to leave the retired prefix.
  it('never ends on the redirect error page for a mixed-case URL', async () => {
    const router = createRouter({
      routeTree,
      context: { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
      history: createMemoryHistory({ initialEntries: ['/dcim/Bridges'] }),
    });
    await router.load();
    expect(router.state.location.pathname).toBe('/dcim/zctrls');
    expect(router.state.matches.some((m) => m.status === 'error')).toBe(false);
  });

  it('answers a near miss with not-found, never with a redirect to itself', () => {
    let thrown: unknown;
    try {
      redirectRetiredZctrlPath({ pathname: '/dcim/bridgeheads', searchStr: '', hash: '' } as ParsedLocation);
    } catch (error) {
      thrown = error;
    }
    expect(isNotFound(thrown)).toBe(true);
  });

  // The zone grouping in the sidebar keys its active tab on the live path, so a bookmarked retired
  // URL has to land on a path the group recognises or the strip shows no selection.
  it('lands on a path the zones group claims, with the Zone Controllers tab active', async () => {
    const landed = await redirectAt('/dcim/bridges');
    expect(activeListingTab(landed, ZONE_GROUP_TABS)?.title).toBe('Zone Controllers');
  });

  it('lands a retired detail URL under the claimed prefix too', async () => {
    const landed = await redirectAt('/dcim/bridges/abc/interfaces');
    expect(isUrlActive(landed, '/dcim/zctrls')).toBe(true);
    expect(activeListingTab(landed, ZONE_GROUP_TABS)?.title).toBe('Zone Controllers');
  });
});
