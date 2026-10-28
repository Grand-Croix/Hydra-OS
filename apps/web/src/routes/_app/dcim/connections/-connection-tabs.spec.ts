import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { CONNECTION_TABS } from './-connection-tabs';

const routeSegments = new Set(
  readdirSync(import.meta.dirname, { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith('-') && !entry.name.startsWith('$'))
    .map((entry) => entry.name.replace(/\.tsx$/, '')),
);

describe('CONNECTION_TABS', () => {
  it('points every tab at a route file in this folder', () => {
    for (const tab of CONNECTION_TABS) {
      expect(routeSegments, `no route for tab "${tab.name}"`).toContain(tab.segment);
    }
  });

  it('starts with the cables tab', () => {
    expect(CONNECTION_TABS[0]?.segment).toBe('cables');
  });
});
