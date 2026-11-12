import assert from 'node:assert/strict';
import { test } from 'node:test';

import { StackEngine } from './engine.js';
import type { PersistenceStore } from './persistence.js';
import { silentLogger, systemClock, type Dispatcher, type StepResult } from './ports.js';
import type { Stack } from './schema.js';

const noopDispatcher: Dispatcher = {
  dispatch: async () => ({ outcome: 'exited', exitCode: 0, outputs: {} }) satisfies StepResult,
};

function fakeStore(): { store: PersistenceStore; saved: Map<string, Stack> } {
  const saved = new Map<string, Stack>();
  const store: PersistenceStore = {
    init: async () => {},
    loadStacks: async () => [],
    saveStack: async (doc) => {
      saved.set(doc.metadata.uid!, structuredClone(doc));
    },
    deleteStack: async (uid) => {
      saved.delete(uid);
    },
    loadRootCa: async () => undefined,
    saveRootCa: async () => {},
    loadSubCas: async () => [],
    loadSubCa: async () => undefined,
    saveSubCa: async () => {},
    deleteSubCa: async () => {},
  };
  return { store, saved };
}

function baseStack(): Stack {
  return {
    apiVersion: 'brokkr.io/v1alpha1',
    kind: 'Stack',
    metadata: { name: 'unit', datacenter: 'dc1', tenant: 'tenant1', allocations: { 'h0-0': 'dev-A' } },
    spec: {
      hosts: [{ provisionCount: 1, profile: 'cpu', image: 'debian-12', roles: ['main'] }],
      roles: {
        main: { faultDomain: 'main', minHealthy: 0, steps: [{ name: 'run', executor: 'bash', command: 'true' }] },
      },
    },
  };
}

function sideStack(): Stack {
  return {
    apiVersion: 'brokkr.io/v1alpha1',
    kind: 'Stack',
    metadata: { name: 'side', datacenter: 'dc1', tenant: 'tenant1' },
    spec: {
      hosts: [{ rentalId: 'side-host', image: 'debian-12', roles: ['side'] }],
      roles: {
        side: { faultDomain: 'side', minHealthy: 0, steps: [{ name: 'run', executor: 'bash', command: 'true' }] },
      },
    },
  };
}

test('layer(): keeps the unit bound to its existing device instead of re-allocating the slot', async () => {
  const { store, saved } = fakeStore();
  const engine = new StackEngine({
    dispatcher: noopDispatcher,
    logger: silentLogger,
    clock: systemClock,
    store,
    options: { autoProvisionClaims: false, reaffirmIdempotent: false, maxWaves: 10, defaultReconcileIntervalMs: 0 },
  });
  await engine.init();
  const uid = await engine.submit(baseStack());

  const result = await engine.layer(uid, sideStack());

  assert.equal(result.ok, true, result.errors.join('; '));
  assert.deepEqual(saved.get(uid)?.metadata.allocations, { 'h0-0': 'dev-A' });
  assert.ok(engine.graph(uid)?.hosts.some((h) => h.id === 'dev-A'));
  assert.equal(saved.get(uid)?.metadata.version, 2);
});
