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

function makeImageStack(image: string, opts: { allocations?: Record<string, string> } = {}): Stack {
  return {
    apiVersion: 'brokkr.io/v1alpha1',
    kind: 'Stack',
    metadata: {
      name: 'imgstack',
      datacenter: 'dc1',
      tenant: 'tenant1',
      image,
      allocations: opts.allocations,
    },
    spec: {
      hosts: [{ provisionCount: 1, profile: 'cpu', image: 'debian-12', roles: ['main'] }],
      roles: {
        main: { faultDomain: 'main', minHealthy: 0, steps: [{ name: 'run', executor: 'bash', path: 'run' }] },
      },
    },
  };
}

function newEngine(store: PersistenceStore) {
  return new StackEngine({
    dispatcher: noopDispatcher,
    logger: silentLogger,
    clock: systemClock,
    store,
    options: { autoProvisionClaims: false, reaffirmIdempotent: false, maxWaves: 10, defaultReconcileIntervalMs: 0 },
  });
}

test('upgrade(): keeps uid, re-images the spec, bumps version, preserves allocations', async () => {
  const { store, saved } = fakeStore();
  const engine = newEngine(store);
  await engine.init();

  const uid = await engine.submit(makeImageStack('oci://x:1', { allocations: { 'h0-0': 'dev-A' } }));
  assert.equal(saved.get(uid)?.metadata.version, 1, 'fresh admit starts at version 1');
  assert.equal(engine.graph(uid)?.hosts[0]?.id, 'dev-A', 'slot bound to dev-A on admit');

  const ret = await engine.upgrade(uid, makeImageStack('oci://x:2'));
  assert.equal(ret, uid, 'upgrade keeps the same uid');
  assert.equal(saved.get(uid)?.metadata.image, 'oci://x:2', 'spec re-imaged to the new ref');
  assert.equal(saved.get(uid)?.metadata.version, 2, 'version bumped because the spec changed');
  assert.equal(engine.graph(uid)?.hosts[0]?.id, 'dev-A', 'same device stays bound after re-image');
});

test('upgrade(): re-imaging to the SAME ref does not bump the version', async () => {
  const { store, saved } = fakeStore();
  const engine = newEngine(store);
  await engine.init();

  const uid = await engine.submit(makeImageStack('oci://x:1', { allocations: { 'h0-0': 'dev-A' } }));
  await engine.upgrade(uid, makeImageStack('oci://x:1'));
  assert.equal(saved.get(uid)?.metadata.version, 1, 'identical spec → no version bump');
});

test('upgrade(): throws for an unknown unit', async () => {
  const { store } = fakeStore();
  const engine = newEngine(store);
  await engine.init();
  await assert.rejects(engine.upgrade('does-not-exist', makeImageStack('oci://x:1')), /not found/);
});
