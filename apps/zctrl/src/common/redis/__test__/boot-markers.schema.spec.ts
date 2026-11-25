import { describe, expect, it } from 'vitest';

import { CLIENT_LEASE_OUTCOMES, PXE_DECISION_MODES } from '../../../dhcp/pxe-decision';
import { dhcpClientLeaseMarkerSchema, dhcpPxeDecisionHashSchema } from '../boot-markers.schema';

describe('dhcpPxeDecisionHashSchema', () => {
  it.each(PXE_DECISION_MODES)('accepts the %s mode the engine records', (mode) => {
    const parsed = dhcpPxeDecisionHashSchema.parse({ outcome: 'leased', at: '1700000000000', mode });

    expect(parsed.mode).toBe(mode);
  });

  it('rejects a mode outside the tuple', () => {
    const parsed = dhcpPxeDecisionHashSchema.safeParse({ outcome: 'leased', at: '1700000000000', mode: 'RELAY' });

    expect(parsed.success).toBe(false);
  });
});

describe('dhcpClientLeaseMarkerSchema', () => {
  it.each(CLIENT_LEASE_OUTCOMES)('accepts the %s outcome the engine records', (outcome) => {
    const parsed = dhcpClientLeaseMarkerSchema.parse({
      at: 1700000000000,
      outcome,
      mode: 'AUTHORITATIVE',
      ip: '10.0.0.10',
    });

    expect(parsed.outcome).toBe(outcome);
  });

  it('rejects an outcome outside the tuple', () => {
    const parsed = dhcpClientLeaseMarkerSchema.safeParse({
      at: 1700000000000,
      outcome: 'renewed',
      mode: 'AUTHORITATIVE',
      ip: '10.0.0.10',
    });

    expect(parsed.success).toBe(false);
  });
});
