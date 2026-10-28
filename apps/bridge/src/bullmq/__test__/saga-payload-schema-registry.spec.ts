import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  clearPluginSagaPayloadSchemas,
  productionSagaPayloadSchemaRegistry,
  registerPluginSagaPayloadSchema,
  sagaPayloadSchemaRegistry,
} from '../saga-payload-schema-registry.provider';
import { validateSagaPayload } from '../saga-payload-validate';

const CORE_SAGAS = [
  'benchmarks',
  'bmc_reset',
  'commission',
  'deprovision',
  'device_health_check',
  'inference_benchmarks',
  'inventory_collection',
  'network_scan',
  'power_off',
  'power_on',
  'power_status',
  'provision',
  'reboot',
  'redfish',
  'sol',
  'sync',
];

describe('saga payload schema registry', () => {
  afterEach(() => {
    clearPluginSagaPayloadSchemas();
  });

  it('holds exactly the production core sagas before any plugin registers', () => {
    expect(Object.keys(productionSagaPayloadSchemaRegistry).sort()).toEqual(CORE_SAGAS);
    expect(Object.keys(sagaPayloadSchemaRegistry).sort()).toEqual(CORE_SAGAS);
  });

  it('serves the very same schema object for every core saga', () => {
    for (const name of CORE_SAGAS) {
      expect(sagaPayloadSchemaRegistry[name]).toBe(productionSagaPayloadSchemaRegistry[name]);
    }
  });

  it('adds a plugin saga schema that validation then enforces', () => {
    registerPluginSagaPayloadSchema('plugin:demo:echo', z.object({ message: z.string() }));

    expect(() => validateSagaPayload('plugin:demo:echo', { message: 'hi' }, sagaPayloadSchemaRegistry)).not.toThrow();
    expect(() => validateSagaPayload('plugin:demo:echo', { message: 7 }, sagaPayloadSchemaRegistry)).toThrow(
      /Invalid payload for saga 'plugin:demo:echo'/,
    );
    expect(Object.hasOwn(productionSagaPayloadSchemaRegistry, 'plugin:demo:echo')).toBe(false);
  });

  it('refuses a second schema for the same plugin saga', () => {
    registerPluginSagaPayloadSchema('plugin:demo:twice', z.object({}));

    expect(() => registerPluginSagaPayloadSchema('plugin:demo:twice', z.object({}))).toThrow(/already registered/);
  });

  it.each(['provision', 'network_scan', 'new_core_saga', 'plugin:UFM:x', 'pluginufm:x'])(
    'refuses to register %s, which is not a plugin saga name',
    (name) => {
      expect(() => registerPluginSagaPayloadSchema(name, z.object({}))).toThrow(/Only a plugin saga/);
    },
  );

  it('clears only plugin schemas so a second boot in the same process can register again', () => {
    registerPluginSagaPayloadSchema('plugin:demo:again', z.object({}));

    clearPluginSagaPayloadSchemas();

    expect(Object.keys(sagaPayloadSchemaRegistry).sort()).toEqual(CORE_SAGAS);
    expect(() => registerPluginSagaPayloadSchema('plugin:demo:again', z.object({}))).not.toThrow();
  });

  it('leaves a core saga schema in place after a refused override', () => {
    const provision = sagaPayloadSchemaRegistry.provision;

    expect(() => registerPluginSagaPayloadSchema('provision', z.object({}))).toThrow();
    expect(sagaPayloadSchemaRegistry.provision).toBe(provision);
  });
});
