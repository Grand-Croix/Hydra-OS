import type { BridgePluginSagaContext } from '@hydrahost/plugin-sdk';
import { describe, expect, it } from 'vitest';
import { z, type ZodSchema } from 'zod';

import type { SagaContext, SagaDef } from '../../saga-framework/saga.types.js';
import { PrefixedBridgePluginSagas } from '../bridge-plugin-sagas.js';

function recordingRegistrar() {
  const defs: SagaDef[] = [];
  const schemas: Array<{ sagaName: string; schema: ZodSchema }> = [];
  return {
    defs,
    schemas,
    registrar: {
      registerSagaDef: (saga: SagaDef) => defs.push(saga),
      registerPayloadSchema: (sagaName: string, schema: ZodSchema) => schemas.push({ sagaName, schema }),
    },
  };
}

function sagaContext(overrides: Partial<SagaContext> = {}): SagaContext {
  return {
    planId: 'plan-1',
    stepName: 'echo',
    deviceId: 'zone-1',
    payload: { message: 'hi' },
    jobId: 'plan-1',
    attempt: 0,
    metadata: { saga_name: 'plugin:demo:echo' },
    stepResults: {},
    workId: 'plan-1:echo:0',
    ...overrides,
  };
}

describe('PrefixedBridgePluginSagas', () => {
  it('registers the saga def and its payload schema under plugin:<id>:<name>', () => {
    const { defs, schemas, registrar } = recordingRegistrar();
    const schema = z.object({ message: z.string() });

    new PrefixedBridgePluginSagas(registrar, 'demo').register(
      { name: 'echo', steps: [{ name: 'echo', execute: async () => ({}) }] },
      schema,
    );

    expect(defs.map((def) => def.name)).toEqual(['plugin:demo:echo']);
    expect(schemas).toEqual([{ sagaName: 'plugin:demo:echo', schema }]);
  });

  it('keeps step names, attempts and recovery targets', () => {
    const { defs, registrar } = recordingRegistrar();

    new PrefixedBridgePluginSagas(registrar, 'demo').register(
      {
        name: 'two_step',
        steps: [
          { name: 'read', operation: 'Read state', execute: async () => ({}) },
          {
            name: 'verify',
            execute: async () => ({}),
            maxAttempts: 2,
            recovery: [{ rewindTo: 'read', description: 'Re-read first' }],
          },
        ],
      },
      z.object({}),
    );

    const [def] = defs;
    expect(def.steps.map((step) => [step.name, step.operation, step.maxAttempts, step.recovery])).toEqual([
      ['read', 'Read state', undefined, undefined],
      ['verify', undefined, 2, [{ rewindTo: 'read', description: 'Re-read first' }]],
    ]);
  });

  it('hands the step only the plugin context fields', async () => {
    const { defs, registrar } = recordingRegistrar();
    const seen: BridgePluginSagaContext[] = [];

    new PrefixedBridgePluginSagas(registrar, 'demo').register(
      {
        name: 'echo',
        steps: [
          {
            name: 'echo',
            execute: async (ctx) => {
              seen.push(ctx);
              return { echoed: ctx.payload };
            },
          },
        ],
      },
      z.object({}),
    );

    const result = await defs[0].steps[0].execute(sagaContext());

    expect(result).toEqual({ echoed: { message: 'hi' } });
    expect(seen).toEqual([
      {
        planId: 'plan-1',
        stepName: 'echo',
        payload: { message: 'hi' },
        attempt: 0,
        metadata: { saga_name: 'plugin:demo:echo' },
        stepResults: {},
        signal: undefined,
      },
    ]);
  });

  it.each(['Echo', 'plugin:other:echo', 'ib-audit', ''])('refuses the saga name %j', (name) => {
    const { defs, schemas, registrar } = recordingRegistrar();

    expect(() =>
      new PrefixedBridgePluginSagas(registrar, 'demo').register({ name, steps: [] }, z.object({})),
    ).toThrow();
    expect(defs).toEqual([]);
    expect(schemas).toEqual([]);
  });
});
