import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import * as listingTabs from '../listing-tabs';
import { buildAppNav } from '../nav';

const ROUTES = join(import.meta.dirname, '../../routes/_app');

function hasListRoute(url: string): boolean {
  const dir = join(ROUTES, url);
  return [`${dir}.tsx`, join(dir, 'index.tsx'), join(dir, '_list')].some((path) => existsSync(path));
}

const groupedTabs = Object.entries(listingTabs)
  .filter(([name]) => name.endsWith('_GROUP_TABS'))
  .flatMap(([, group]) => group);

const tabs = buildAppNav({ isSupplier: true, docsUrl: '/docs' })
  .flatMap((section) => section.items)
  .flatMap((leaf) => leaf.tabs ?? []);

describe('sidebar tab groups', () => {
  it('points every tab at a list route', () => {
    expect(tabs.length).toBeGreaterThan(0);
    for (const tab of tabs) {
      expect(hasListRoute(tab.url), `no list route for "${tab.title}" (${tab.url})`).toBe(true);
    }
  });

  it('points every tab of every group at a list route', () => {
    for (const tab of groupedTabs) {
      expect(hasListRoute(tab.url), `no list route for "${tab.title}" (${tab.url})`).toBe(true);
    }
  });
});

describe('listing tab groups', () => {
  it('puts each page in exactly one group', () => {
    const urls = groupedTabs.map((tab) => tab.url);
    expect(urls.length).toBeGreaterThan(0);
    expect(new Set(urls).size).toBe(urls.length);
  });

  it('never groups a page that has its own Active / Decommissioned tabs', () => {
    for (const tab of groupedTabs) {
      expect(existsSync(join(ROUTES, tab.url, 'decommissioned.tsx')), tab.url).toBe(false);
    }
  });

  it('calls the zone controllers', () => {
    expect(listingTabs.ZONE_GROUP_TABS.find((tab) => tab.url === '/dcim/zctrls')?.title).toBe('Zone Controllers');
  });
});
