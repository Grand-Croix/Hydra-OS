import { matchesGlob } from 'node:path';
import { describe, expect, it } from 'vitest';
import liveConfig from './vitest.config';
import unitConfig from './vitest.unit.config';

const takes = (globs: string[] | undefined, file: string): boolean => (globs ?? []).some((g) => matchesGlob(file, g));

describe('the live and unit vitest configs', () => {
  it.each([
    ['hub-client.unit.test.ts', 'unit'],
    ['scenario/engine.unit.test.ts', 'unit'],
    ['zones/new-area.unit.test.ts', 'unit'],
    ['scenario.test.ts', 'live'],
    ['zones/new-area.test.ts', 'live'],
  ])('gives %s to the %s run only', (file, run) => {
    const live = takes(liveConfig.test?.include, file) && !takes(liveConfig.test?.exclude, file);
    const unit = takes(unitConfig.test?.include, file);
    expect({ live, unit }).toEqual({ live: run === 'live', unit: run === 'unit' });
  });
});
