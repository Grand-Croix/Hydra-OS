import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { VRF_TABS } from '~/components/vrfs/vrf-detail';

const routeSegments = new Set(
  readdirSync(import.meta.dirname, { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith('-') && !entry.name.startsWith('$'))
    .map((entry) => entry.name.replace(/\.tsx$/, ''))
    .map((name) => (name === 'index' ? '' : name)),
);

describe('VRF_TABS', () => {
  it('points every tab at a route file in this folder', () => {
    for (const tab of VRF_TABS) {
      expect(routeSegments, `no route for tab "${tab.name}"`).toContain(tab.segment);
    }
  });

  it('starts with the landing tab', () => {
    expect(VRF_TABS[0]?.segment).toBe('');
  });
});
