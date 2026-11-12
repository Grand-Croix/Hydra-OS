import { CORE_CONTRACTS } from '@hydrahost/plugin-sdk';
import { describe, expect, it } from 'vitest';

import { droppedByBinding } from '../contract-groups';

const LEAD_SLOTS = ['inventory-page-extras', 'inventory-item-cta', 'inventory-device-provision'];

const BINDINGS = [
  {
    contract: 'hydraos/lead-capture/v1',
    provider: 'hubspot-leads',
    candidates: ['hubspot-leads', 'salesforce-leads'],
    slots: LEAD_SLOTS,
  },
];

describe('lead capture grouping', () => {
  it('groups the three inventory lead slots in the core definition', () => {
    expect(CORE_CONTRACTS['hydraos/lead-capture/v1']).toMatchObject({
      cardinality: 'one',
      runsOn: 'web',
      slots: LEAD_SLOTS,
    });
  });

  it('drops every salesforce-leads contribution to the group while hubspot-leads holds the binding', () => {
    expect(LEAD_SLOTS.map((slot) => droppedByBinding('salesforce-leads', slot, BINDINGS))).toEqual([true, true, true]);
    expect(LEAD_SLOTS.map((slot) => droppedByBinding('hubspot-leads', slot, BINDINGS))).toEqual([false, false, false]);
  });

  it('keeps a salesforce-leads contribution to a slot outside the group', () => {
    expect(droppedByBinding('salesforce-leads', 'app-banner', BINDINGS)).toBe(false);
  });
});
