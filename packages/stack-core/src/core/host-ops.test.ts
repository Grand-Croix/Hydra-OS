import assert from 'node:assert/strict';
import { test } from 'node:test';

import { StackEngine } from './engine.js';
import type { PersistenceStore } from './persistence.js';
import { silentLogger, systemClock, type Dispatcher, type StepResult } from './ports.js';
import type { Stack } from './schema.js';

function recordingDispatcher(): { hosts: string[]; dispatcher: Dispatcher } {
  const hosts: string[] = [];
  const dispatcher: Dispatcher = {
    dispatch: async (slice) => {
      hosts.push(slice.hostId);
      return { outcome: 'exited', exitCode: 0, outputs: {} } satisfies StepResult;
    },
  };
  return { hosts, dispatcher };
}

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

function makeStack(allocations: Record<string, string>): Stack {
  return {
    apiVersion: 'brokkr.io/v1alpha1',
    kind: 'Stack',
    metadata: { name: 'evac', datacenter: 'dc1', tenant: 't1', image: 'oci://x:1', allocations },
    spec: {
      hosts: [{ provisionCount: 2, profile: 'cpu', image: 'debian-12', roles: ['worker'] }],
      roles: {
        worker: {
          faultDomain: 'worker',
          minHealthy: 0,
          steps: [{ name: 'run', executor: 'bash', path: 'run' }],
          lifecycle: { onEvacuate: { steps: [{ name: 'die', executor: 'bash', path: 'die' }] } },
        },
      },
    },
  };
}

function newEngine(store: PersistenceStore, dispatcher: Dispatcher) {
  return new StackEngine({
    dispatcher,
    logger: silentLogger,
    clock: systemClock,
    store,
    options: { autoProvisionClaims: false, reaffirmIdempotent: false, maxWaves: 10, defaultReconcileIntervalMs: 0 },
  });
}

test("dispatchLifecycleEvent evacuate { hostId } targets only that host's die handler", async () => {
  const { store } = fakeStore();
  const { hosts, dispatcher } = recordingDispatcher();
  const engine = newEngine(store, dispatcher);
  await engine.init();
  const uid = await engine.submit(makeStack({ 'h0-0': 'dev-A', 'h0-1': 'dev-B' }));

  const count = await engine.dispatchLifecycleEvent(uid, 'evacuate', { hostId: 'dev-A' });
  assert.equal(count, 1, 'one die step dispatched');
  assert.deepEqual(hosts, ['dev-A'], 'only the targeted host received the die');
});

test('releaseHostSlot frees the targeted slot and leaves the others bound', async () => {
  const { store, saved } = fakeStore();
  const { dispatcher } = recordingDispatcher();
  const engine = newEngine(store, dispatcher);
  await engine.init();
  const uid = await engine.submit(makeStack({ 'h0-0': 'dev-A', 'h0-1': 'dev-B' }));

  const { slotKey, deviceId } = await engine.releaseHostSlot(uid, 'dev-A');
  assert.equal(slotKey, 'h0-0');
  assert.equal(deviceId, 'dev-A');

  assert.equal(saved.get(uid)?.metadata.allocations?.['h0-0'], undefined, 'h0-0 allocation removed');
  assert.equal(saved.get(uid)?.metadata.allocations?.['h0-1'], 'dev-B', 'h0-1 allocation kept');

  const hosts = engine.graph(uid)?.hosts ?? [];
  assert.ok(!hosts.some((h) => h.id === 'dev-A'), 'dev-A no longer bound');
  assert.ok(
    hosts.some((h) => h.unallocated),
    'a slot is now awaiting a fresh machine',
  );
  assert.ok(
    hosts.some((h) => h.id === 'dev-B'),
    'dev-B still bound',
  );
});

test('releaseHostSlot throws for an unknown host', async () => {
  const { store } = fakeStore();
  const { dispatcher } = recordingDispatcher();
  const engine = newEngine(store, dispatcher);
  await engine.init();
  const uid = await engine.submit(makeStack({ 'h0-0': 'dev-A', 'h0-1': 'dev-B' }));
  await assert.rejects(engine.releaseHostSlot(uid, 'nope'), /not found/);
});
