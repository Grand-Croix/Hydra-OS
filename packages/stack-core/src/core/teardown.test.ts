import assert from 'node:assert/strict';
import { test } from 'node:test';

import { StackEngine } from './engine.js';
import type { PersistenceStore } from './persistence.js';
import { silentLogger, systemClock, type Dispatcher, type StepDispatch, type StepResult } from './ports.js';
import type { Stack } from './schema.js';

type TeardownBehaviour = (d: StepDispatch) => StepResult | 'unreachable';

function recordingDispatcher(onTeardown: TeardownBehaviour = () => ({ outcome: 'exited', exitCode: 0, outputs: {} })) {
  const teardownCalls: string[] = [];
  const dispatcher: Dispatcher = {
    dispatch: async (d) => {
      if (!d.teardown) return { outcome: 'exited', exitCode: 0, outputs: {} };
      teardownCalls.push(`${d.role}/${d.step}`);
      const result = onTeardown(d);
      if (result === 'unreachable') throw new Error('no agent session');
      return result;
    },
  };
  return { dispatcher, teardownCalls };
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

function makeStack(): Stack {
  return {
    apiVersion: 'brokkr.io/v1alpha1',
    kind: 'Stack',
    metadata: { name: 'td', datacenter: 'dc1', tenant: 't1' },
    spec: {
      hosts: [
        { rentalId: 'db-1', image: 'debian-12', roles: ['db'] },
        { rentalId: 'app-1', image: 'debian-12', roles: ['app'] },
      ],
      roles: {
        db: {
          faultDomain: 'db',
          minHealthy: 0,
          steps: [{ name: 'init', executor: 'bash', command: 'true' }],
          teardown: [{ name: 'drop', executor: 'bash', command: 'true' }],
        },
        app: {
          faultDomain: 'app',
          minHealthy: 0,
          dependsOn: ['db'],
          steps: [{ name: 'run', executor: 'bash', command: 'true' }],
          teardown: [
            { name: 'stop', executor: 'bash', command: 'true' },
            { name: 'drain', executor: 'bash', command: 'true' },
          ],
        },
      },
    },
  };
}

async function admitted(dispatcher: Dispatcher) {
  const { store, saved } = fakeStore();
  const engine = new StackEngine({
    dispatcher,
    logger: silentLogger,
    clock: systemClock,
    store,
    options: { autoProvisionClaims: false, reaffirmIdempotent: false, maxWaves: 10, defaultReconcileIntervalMs: 0 },
  });
  await engine.init();
  const uid = await engine.submit(makeStack());
  return { engine, saved, uid };
}

test('remove() tears down dependents first and steps in reverse, then forgets the stack', async () => {
  const { dispatcher, teardownCalls } = recordingDispatcher();
  const { engine, saved, uid } = await admitted(dispatcher);

  assert.equal(await engine.remove(uid), true);

  assert.deepEqual(teardownCalls, ['app/drain', 'app/stop', 'db/drop']);
  assert.equal(engine.has(uid), false);
  assert.equal(saved.has(uid), false);
});

test('remove() keeps the stack admitted when a teardown step reports DegradedOnRemoval (exit 255)', async () => {
  const { dispatcher, teardownCalls } = recordingDispatcher((d) =>
    d.step === 'stop'
      ? { outcome: 'exited', exitCode: 255, outputs: {} }
      : { outcome: 'exited', exitCode: 0, outputs: {} },
  );
  const { engine, saved, uid } = await admitted(dispatcher);

  assert.equal(await engine.remove(uid), false);

  assert.deepEqual(teardownCalls, ['app/drain', 'app/stop']);
  assert.equal(engine.has(uid), true);
  assert.equal(saved.has(uid), true);
  assert.equal(engine.graph(uid)?.phase, 'Degraded');
});

test('remove() does not let an unreachable host block removal', async () => {
  const { dispatcher, teardownCalls } = recordingDispatcher((d) =>
    d.step === 'drain' ? 'unreachable' : { outcome: 'exited', exitCode: 0, outputs: {} },
  );
  const { engine, uid } = await admitted(dispatcher);

  assert.equal(await engine.remove(uid), true);

  assert.deepEqual(teardownCalls, ['app/drain', 'app/stop', 'db/drop']);
  assert.equal(engine.has(uid), false);
});

test('remove() revokes the stack so its hosts can no longer present credentials', async () => {
  const { dispatcher } = recordingDispatcher();
  const { engine, uid } = await admitted(dispatcher);
  assert.equal(engine.isAgentRevoked(uid, 'app-1'), false);

  await engine.remove(uid);

  assert.equal(engine.isAgentRevoked(uid, 'app-1'), true);
});
