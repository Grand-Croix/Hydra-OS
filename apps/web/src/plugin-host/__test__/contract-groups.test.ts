import { describe, expect, it } from 'vitest';

import { type BindingRow, droppedByBinding } from '../contract-groups';

const LEAD_CAPTURE: BindingRow = {
  contract: 'hydraos/lead-capture/v1',
  provider: 'hubspot-leads',
  candidates: ['hubspot-leads', 'salesforce-leads'],
  slots: ['inventory-page-extras', 'inventory-item-cta'],
};

const UNHELD: BindingRow = { ...LEAD_CAPTURE, provider: null };

describe('droppedByBinding', () => {
  it('drops nothing when the hub sends no bindings', () => {
    expect(droppedByBinding('salesforce-leads', 'inventory-page-extras', undefined)).toBe(false);
  });

  it('drops a grouped contribution from a candidate that does not hold the binding', () => {
    expect(droppedByBinding('salesforce-leads', 'inventory-page-extras', [LEAD_CAPTURE])).toBe(true);
  });

  it('keeps the grouped contribution of the binding holder', () => {
    expect(droppedByBinding('hubspot-leads', 'inventory-page-extras', [LEAD_CAPTURE])).toBe(false);
  });

  it('keeps a contribution to a slot that the contract does not group', () => {
    expect(droppedByBinding('salesforce-leads', 'app-banner', [LEAD_CAPTURE])).toBe(false);
  });

  it('keeps a grouped contribution from a plugin that is not a candidate', () => {
    expect(droppedByBinding('analytics', 'inventory-page-extras', [LEAD_CAPTURE])).toBe(false);
  });

  it('drops the grouped contribution of every candidate when no plugin holds the binding', () => {
    expect(droppedByBinding('hubspot-leads', 'inventory-item-cta', [UNHELD])).toBe(true);
    expect(droppedByBinding('salesforce-leads', 'inventory-item-cta', [UNHELD])).toBe(true);
  });
});
