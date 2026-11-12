import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { buildAppNav } from '../nav';

const ROUTES = join(import.meta.dirname, '../../routes/_app');

function hasListRoute(url: string): boolean {
  const dir = join(ROUTES, url);
  return [`${dir}.tsx`, join(dir, 'index.tsx'), join(dir, '_list')].some((path) => existsSync(path));
}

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
});
