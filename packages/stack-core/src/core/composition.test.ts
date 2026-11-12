import assert from 'node:assert/strict';
import { test } from 'node:test';

import { StackEngine } from './engine.js';
import type { PersistenceStore } from './persistence.js';
import { silentLogger, systemClock, type Dispatcher, type StepResult } from './ports.js';
import type { Stack } from './schema.js';

function noopDispatcher(): Dispatcher {
  return {
    dispatch: async (): Promise<StepResult> => ({ outcome: 'exited', exitCode: 0, outputs: {} }),
  };
}

function fakeStore(): PersistenceStore {
  return {
    init: async () => {},
    loadStacks: async () => [],
    saveStack: async () => {},
    deleteStack: async () => {},
    loadRootCa: async () => undefined,
    saveRootCa: async () => {},
    loadSubCas: async () => [],
    loadSubCa: async () => undefined,
    saveSubCa: async () => {},
    deleteSubCa: async () => {},
  };
}

function newEngine(): StackEngine {
  return new StackEngine({
    dispatcher: noopDispatcher(),
    logger: silentLogger,
    clock: systemClock,
    store: fakeStore(),
    options: { autoProvisionClaims: false, reaffirmIdempotent: false, maxWaves: 10, defaultReconcileIntervalMs: 0 },
  });
}

function makeStack(): Stack {
  return {
    apiVersion: 'brokkr.io/v1alpha1',
    kind: 'Stack',
    metadata: { name: 'comp-test', datacenter: 'dc1', tenant: 't1' },
    spec: {
      hosts: [
        { rentalId: 'gpu-1', image: 'debian-12', roles: ['db'] },
        { rentalId: 'gpu-2', image: 'debian-12', roles: ['app'] },
      ],
      roles: {
        db: { faultDomain: 'db', minHealthy: 0, steps: [{ name: 'init', executor: 'bash', command: 'echo db' }] },
        app: {
          faultDomain: 'app',
          minHealthy: 0,
          dependsOn: ['db'],
          steps: [{ name: 'run', executor: 'bash', command: 'echo app' }],
        },
      },
    },
  };
}

test('composition() returns stack JSON, version, role order, and an identity-only roster', async () => {
  const engine = newEngine();
  await engine.init();
  const uid = await engine.submit(makeStack());

  const comp = engine.composition(uid);
  assert.ok(comp, 'composition is defined for an admitted stack');

  assert.equal(comp.version, 1);

  assert.deepEqual(comp.roleOrder, ['db', 'app']);

  const roster = [...comp.roster].sort((a, b) => a.rentalId.localeCompare(b.rentalId));
  assert.deepEqual(roster, [
    { rentalId: 'gpu-1', roles: ['db'] },
    { rentalId: 'gpu-2', roles: ['app'] },
  ]);

  const parsed = JSON.parse(comp.stackJson) as Stack;
  assert.equal(parsed.kind, 'Stack');
  assert.equal(parsed.metadata.uid, uid);
  assert.ok(parsed.spec.roles.db && parsed.spec.roles.app, 'roles survive the round-trip');
});

test('composition() is undefined for an unknown stack', () => {
  const engine = newEngine();
  assert.equal(engine.composition('does-not-exist'), undefined);
});
