import assert from 'node:assert/strict';
import { test } from 'node:test';

import { StackEngine } from './engine.js';
import { silentLogger, systemClock, type Dispatcher, type StepResult } from './ports.js';
import { buildState, DEFAULT_OPTIONS, reconcileWave, type ReconcileDeps } from './reconciler.js';
import type { Stack } from './schema.js';

const CLOCK = { now: () => 0 };

function makeProvisionStack(uid?: string): Stack {
  return {
    apiVersion: 'brokkr.io/v1alpha1',
    kind: 'Stack',
    metadata: {
      name: 'test-comp',
      datacenter: 'dc1',
      tenant: 'tenant1',
      uid,
    },
    spec: {
      requires: [
        {
          kind: 'ibpartition.hydrahost.com',
          reference: 'storage',
          provision: true,
          spec: { network: 'fabric-01', pkey: 'auto' },
        },
      ],
      hosts: [{ rentalId: 'host-1', image: 'ubuntu:22.04', roles: ['main'] }],
      roles: {
        main: {
          faultDomain: 'main',
          minHealthy: 0,
          steps: [
            {
              name: 'mount',
              executor: 'bash',
              image: 'registry.example.com/mount:latest',
              inputs: [
                {
                  name: 'endpoint',
                  from: {
                    kind: 'required',
                    reference: 'storage',
                    path: 'surface.endpoint',
                  },
                },
              ],
            },
          ],
        },
      },
    },
  };
}

function makeProvisionFalseStack(): Stack {
  return {
    apiVersion: 'brokkr.io/v1alpha1',
    kind: 'Stack',
    metadata: { name: 'consumer', datacenter: 'dc1', tenant: 'tenant1' },
    spec: {
      requires: [
        {
          kind: 'storage.hydrahost.com/weka',
          reference: 'storage',
          provision: false,
          claimRef: { kind: 'claim.weka.storage.hydrahost.com', name: 'weka-tenant-claim' },
        },
      ],
      hosts: [{ rentalId: 'host-2', image: 'ubuntu:22.04', roles: ['main'] }],
      roles: {
        main: {
          faultDomain: 'main',
          minHealthy: 0,
          steps: [{ name: 'mount', executor: 'bash', image: 'registry.example.com/mount:latest' }],
        },
      },
    },
  };
}

const successDispatcher: Dispatcher = {
  dispatch: async (_slice) => ({ outcome: 'exited', exitCode: 0, outputs: {} }) satisfies StepResult,
};

function recordingDispatcher(): { names: string[]; dispatcher: Dispatcher } {
  const names: string[] = [];
  const dispatcher: Dispatcher = {
    dispatch: async (slice) => {
      names.push(slice.step);
      return { outcome: 'exited', exitCode: 0, outputs: {} };
    },
  };
  return { names, dispatcher };
}

function baseDeps(overrides: Partial<ReconcileDeps> = {}): ReconcileDeps {
  return {
    dispatcher: successDispatcher,
    logger: silentLogger,
    clock: CLOCK,
    options: { ...DEFAULT_OPTIONS, autoProvisionClaims: false },
    ...overrides,
  };
}

test('provision:true claim: step is Blocked when no resolver and autoProvisionClaims:false', async () => {
  const comp = makeProvisionStack('uid-1');
  const state = buildState(comp, CLOCK);

  const { names, dispatcher } = recordingDispatcher();
  const deps = baseDeps({ dispatcher });

  await reconcileWave(state, deps);

  const claim = state.claims.get('storage');
  assert.equal(claim?.active, false, 'provision:true claim must NOT be active without resolver');

  assert.equal(names.length, 0, 'step must not be dispatched while claim is inactive');

  const stepKey = [...state.steps.keys()][0];
  assert.ok(stepKey, 'step instance should exist');
  assert.equal(state.steps.get(stepKey)?.status, 'Blocked', 'step must be Blocked when claim is inactive');
});

test('provision:true claim: step dispatches after provisionClaimResolver returns true', async () => {
  const comp = makeProvisionStack('uid-2');
  const state = buildState(comp, CLOCK);

  const { names, dispatcher } = recordingDispatcher();
  const deps = baseDeps({
    dispatcher,
    provisionClaimResolver: (_uid, reference, _kind) => reference === 'storage',
  });

  await reconcileWave(state, deps);

  const claim = state.claims.get('storage');
  assert.equal(claim?.active, true, 'provision:true claim must be active when resolver returns true');

  assert.ok(names.includes('mount'), 'step must be dispatched once claim is Active');
});

test('provision:true claim: stays Blocked across multiple waves without activation', async () => {
  const comp = makeProvisionStack('uid-3');
  const state = buildState(comp, CLOCK);

  const { names, dispatcher } = recordingDispatcher();
  const deps = baseDeps({ dispatcher });

  for (let i = 0; i < 3; i++) {
    await reconcileWave(state, deps);
  }

  const claim = state.claims.get('storage');
  assert.equal(claim?.active, false, 'claim must remain inactive after multiple waves');
  assert.equal(names.length, 0, 'step must not dispatch across any wave');
});

test('engine.activateClaim(): next wave activates provision:true claim and allows step dispatch', async () => {
  const { names, dispatcher } = recordingDispatcher();

  const engine = new StackEngine({
    dispatcher,
    logger: silentLogger,
    clock: systemClock,
    options: {
      autoProvisionClaims: false,
      reaffirmIdempotent: false,
      maxWaves: 10,
      defaultReconcileIntervalMs: 0,
    },
  });
  await engine.init();

  const comp = makeProvisionStack();
  const uid = await engine.submit(comp);

  await engine.reconcile(uid);
  assert.equal(names.length, 0, 'step must not dispatch before activateClaim()');

  engine.activateClaim(uid, 'storage');

  await engine.reconcile(uid);
  assert.ok(names.includes('mount'), 'step must dispatch after activateClaim() on next wave');
});

test('engine.activateClaim(): throws on unknown reference', async () => {
  const engine = new StackEngine({
    dispatcher: successDispatcher,
    logger: silentLogger,
    clock: systemClock,
    options: {
      autoProvisionClaims: false,
      reaffirmIdempotent: false,
      maxWaves: 10,
      defaultReconcileIntervalMs: 0,
    },
  });
  await engine.init();
  const uid = await engine.submit(makeProvisionStack());

  assert.throws(() => engine.activateClaim(uid, 'nonexistent'), /no claim with reference "nonexistent"/);
});

test('engine.activateClaim(): throws when claim is not provision:true', async () => {
  const engine = new StackEngine({
    dispatcher: successDispatcher,
    logger: silentLogger,
    clock: systemClock,
    options: {
      autoProvisionClaims: false,
      reaffirmIdempotent: false,
      maxWaves: 10,
      defaultReconcileIntervalMs: 0,
    },
  });
  await engine.init();
  const uid = await engine.submit(makeProvisionFalseStack());

  assert.throws(() => engine.activateClaim(uid, 'storage'), /not a provision:true claim/);
});

test('autoProvisionClaims:true (sim mode): provision:true claim auto-activates', async () => {
  const comp = makeProvisionStack('uid-7');
  const state = buildState(comp, CLOCK);

  const { names, dispatcher } = recordingDispatcher();
  const deps = baseDeps({
    dispatcher,
    options: { ...DEFAULT_OPTIONS, autoProvisionClaims: true },
  });

  await reconcileWave(state, deps);

  const claim = state.claims.get('storage');
  assert.equal(claim?.active, true, 'sim mode: provision:true claim must auto-activate');
  assert.ok(names.includes('mount'), 'sim mode: step must dispatch after auto-provisioning');
});
