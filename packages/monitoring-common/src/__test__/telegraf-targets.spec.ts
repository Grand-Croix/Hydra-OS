// The zone controller and telegraf-manager both derive their device type from this schema, so it is the wire contract.
import { describe, expect, it } from 'vitest';

import { targetDeviceSchema, targetUpsertBodySchema, targetsSnapshotSchema } from '../telegraf-targets';

const DEVICE = {
  device_id: 'pdu-1',
  kind: 'pdu',
  pdu_profile: 'apc',
  bmc_ip: '10.4.0.2',
  address_families: ['ipmi'],
  icmp_addresses: { ipmi: '10.4.0.2' },
  monitoring_tier: 'degraded',
  snmp_v3: { user: 'brokkr', auth_protocol: 'SHA256', priv_protocol: 'AES256' },
  snmp_community: null,
  switch_nos: 'cumulus',
  internal_name: 'PDU-A1',
  secrets_rev: 2,
};

describe('telegraf target descriptor', () => {
  it('keeps every field the zone controller pushes, so the manager sees what it resolved', () => {
    expect(targetDeviceSchema.parse(DEVICE)).toEqual(DEVICE);
    expect(targetsSnapshotSchema.parse({ devices: [DEVICE] }).devices).toEqual([DEVICE]);
  });

  it('takes the device id of an upsert from the path, not the body', () => {
    expect(targetUpsertBodySchema.parse(DEVICE)).not.toHaveProperty('device_id');
  });

  it('drops a field outside the contract, rejects values neither side knows, and accepts the nullable fields as null', () => {
    expect(targetDeviceSchema.parse({ ...DEVICE, sensors_disabled: true })).not.toHaveProperty('sensors_disabled');
    expect(targetDeviceSchema.safeParse({ ...DEVICE, monitoring_tier: 'paused' }).success).toBe(false);
    expect(targetDeviceSchema.safeParse({ ...DEVICE, snmp_community: '' }).success).toBe(false);
    expect(targetDeviceSchema.safeParse({ ...DEVICE, switch_nos: 'not-a-nos' }).success).toBe(false);
    expect(targetDeviceSchema.parse({ ...DEVICE, switch_nos: null, snmp_v3: null })).toMatchObject({
      switch_nos: null,
      snmp_v3: null,
    });
  });
});
