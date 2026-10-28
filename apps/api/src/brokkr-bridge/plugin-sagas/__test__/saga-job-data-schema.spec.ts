import { describe, expect, it } from 'vitest';
import { pluginSagaNameSchema, sagaJobDataSchema, sagaNames, sagaNameSchema } from '../../types/queue.types';

function jobData(sagaName: unknown) {
  return { plan_id: 'plan-1', saga_name: sagaName, payload: {}, device_id: 'device-1' };
}

describe('sagaJobDataSchema saga_name', () => {
  it('still lists exactly the core sagas', () => {
    expect([...sagaNames]).toEqual([
      'benchmarks',
      'inference_benchmarks',
      'provision',
      'deprovision',
      'commission',
      'redfish',
      'network_scan',
      'enrich_via_pxe',
      'inventory_collection',
      'ipxe_build',
      'sync',
      'reboot',
      'power_on',
      'power_off',
      'power_status',
      'device_health_check',
      'bmc_reset',
      'secret_reveal',
    ]);
  });

  it.each([...sagaNames])('validates the core saga %s exactly as before', (name) => {
    expect(sagaJobDataSchema.parse(jobData(name))).toEqual(jobData(name));
    expect(sagaNameSchema.safeParse(name).success).toBe(true);
  });

  it.each(['plugin:ufm:ib_partition_apply', 'plugin:demo:echo'])('accepts the plugin saga %s', (name) => {
    expect(sagaJobDataSchema.parse(jobData(name)).saga_name).toBe(name);
    expect(pluginSagaNameSchema.safeParse(name).success).toBe(true);
  });

  it.each(['plugin:UFM:x', 'plugin::x', 'pluginufm:x', 'plugin:ufm:', 'plugin:ufm:a:b', 'unknown_saga', '', 42, null])(
    'rejects %j',
    (name) => {
      expect(sagaJobDataSchema.safeParse(jobData(name)).success).toBe(false);
    },
  );

  it('keeps plugin names out of the core saga enum', () => {
    expect(sagaNameSchema.safeParse('plugin:ufm:ib_partition_apply').success).toBe(false);
  });
});
