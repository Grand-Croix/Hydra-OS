import { describe, expect, it } from 'vitest';

import { HealthRecordSensorDemotion, type HealthRecordReader } from '../health-sensor-demotion';

function reader(record: Record<string, unknown> | null | 'throw' | 'garbage'): HealthRecordReader {
  return {
    get: async () => {
      if (record === 'throw') throw new Error('redis down');
      if (record === 'garbage') return '{not json';
      return record === null ? null : JSON.stringify(record);
    },
  };
}

function demotion(record: Record<string, unknown> | null | 'throw' | 'garbage'): HealthRecordSensorDemotion {
  return new HealthRecordSensorDemotion(reader(record));
}

describe('HealthRecordSensorDemotion', () => {
  it('not demoted when there is no health record', async () => {
    expect(await demotion(null).isDemoted('d')).toBe(false);
  });

  it('not demoted when creds are valid', async () => {
    expect(await demotion({ bmc_creds_valid: true, bmc_ipmi_reachable: true }).isDemoted('d')).toBe(false);
  });

  it('demoted when creds are explicitly invalid', async () => {
    expect(await demotion({ bmc_creds_valid: false }).isDemoted('d')).toBe(true);
  });

  it('demoted when creds are unverifiable but the BMC is reachable (session failure)', async () => {
    expect(await demotion({ bmc_creds_valid: null, bmc_redfish_reachable: true }).isDemoted('d')).toBe(true);
    expect(await demotion({ bmc_creds_valid: null, bmc_ipmi_reachable: true }).isDemoted('d')).toBe(true);
  });

  it('not demoted when creds are unverifiable and the BMC is unreachable', async () => {
    expect(
      await demotion({ bmc_creds_valid: null, bmc_ipmi_reachable: false, bmc_redfish_reachable: false }).isDemoted('d'),
    ).toBe(false);
  });

  it('fails open (not demoted) on malformed json or a redis error', async () => {
    expect(await demotion('garbage').isDemoted('d')).toBe(false);
    expect(await demotion('throw').isDemoted('d')).toBe(false);
  });
});
