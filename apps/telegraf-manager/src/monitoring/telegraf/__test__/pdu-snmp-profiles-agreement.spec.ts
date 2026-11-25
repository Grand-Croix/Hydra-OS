// The zone controller picks a pdu profile and telegraf-manager renders its poll from a hand-mirrored copy:
// proves a one-sided edit to either copy fails.
import { describe, expect, it } from 'vitest';

import { PDU_PROFILES as ZCTRL_PDU_PROFILES } from '../../../../../zctrl/src/monitoring/telegraf/pdu-snmp-profiles';
import { PDU_PROFILES } from '../pdu-snmp-profiles';

describe('pdu snmp profiles agreement', () => {
  it('keeps the zone controller copy polling the same oids, scales and tables as this one', () => {
    const polled = (profiles: typeof PDU_PROFILES) =>
      Object.fromEntries(
        Object.entries(profiles).map(([key, { vendor, sysobjectid_prefix, fields, tables }]) => [
          key,
          { vendor, sysobjectid_prefix, fields, tables },
        ]),
      );

    expect(polled(ZCTRL_PDU_PROFILES)).toEqual(polled(PDU_PROFILES));
  });
});
