import { RackSummarySchema, ZoneSummarySchema } from '@repo/api-client';
import { isRecord } from '@repo/utils';
import { describe, expect, it } from 'vitest';

import { nameSummarySelect, rackSummarySelect } from '../summary-select';

type Select = { readonly [key: string]: true | { readonly select: Select } };

function project(row: Record<string, unknown>, select: Select): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(select).map(([key, rule]) => {
      const value = row[key];
      return [key, rule === true || !isRecord(value) ? value : project(value, rule.select)];
    }),
  );
}

const ZONE_ROW = { id: '9b8c7d6e-5f4a-4b3c-8d2e-1f0a9b8c7d6e', name: 'dal1', slug: 'dal1', region: 'us-south' };
const RACK_ROW = { id: '4f1a3c2e-8b7d-4e6f-9a0b-1c2d3e4f5a6b', name: 'R01', heightU: 42, zone: ZONE_ROW };

describe('summary selects', () => {
  it('nameSummarySelect projects exactly the fields a name summary accepts', () => {
    expect(ZoneSummarySchema.parse(project(ZONE_ROW, nameSummarySelect))).toEqual({ id: ZONE_ROW.id, name: 'dal1' });
  });

  it('rackSummarySelect projects the rack and its nested zone summary', () => {
    expect(RackSummarySchema.parse(project(RACK_ROW, rackSummarySelect))).toEqual({
      id: RACK_ROW.id,
      name: 'R01',
      zone: { id: ZONE_ROW.id, name: 'dal1' },
    });
  });
});
