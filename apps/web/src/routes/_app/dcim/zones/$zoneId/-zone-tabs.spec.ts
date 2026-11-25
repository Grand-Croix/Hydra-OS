import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { ZONE_TABS } from './-zone-tabs';

const tabBodies = readdirSync(import.meta.dirname, { recursive: true, encoding: 'utf8' }).filter(
  (path) => path.endsWith('.tsx') && path !== 'route.tsx',
);

const routeSegments = new Set(
  readdirSync(import.meta.dirname, { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith('-') && !entry.name.startsWith('$'))
    .map((entry) => entry.name.replace(/\.tsx$/, ''))
    .map((name) => (name === 'index' ? '' : name)),
);

describe('ZONE_TABS', () => {
  it('points every tab at a route file in this folder', () => {
    for (const tab of ZONE_TABS) {
      expect(routeSegments, `no route for tab "${tab.name}"`).toContain(tab.segment);
    }
  });

  it('starts with the landing tab', () => {
    expect(ZONE_TABS[0]?.segment).toBe('');
  });

  it('never puts a second tab strip inside a tab', () => {
    for (const path of tabBodies) {
      const source = readFileSync(join(import.meta.dirname, path), 'utf8');
      expect(source, path).not.toMatch(/ResponsiveNavTabs|<TabsList/);
    }
  });
});
