import assert from 'node:assert/strict';
import { test } from 'node:test';

import { specChanged } from './engine.js';
import type { Stack } from './schema.js';

function stack(overrides: Partial<Stack['metadata']> = {}, command = 'true'): Stack {
  return {
    apiVersion: 'brokkr.io/v1alpha1',
    kind: 'Stack',
    metadata: { name: 'unit', datacenter: 'dc1', tenant: 't1', uid: 'u1', ...overrides },
    spec: {
      hosts: [{ provisionCount: 1, image: 'debian-12', roles: ['main'] }],
      roles: { main: { faultDomain: 'main', minHealthy: 0, steps: [{ name: 'run', executor: 'bash', command }] } },
    },
  };
}

test('specChanged ignores engine-owned allocations so re-binding devices never bumps the stack version', () => {
  assert.equal(
    specChanged(stack({ allocations: { 'h0-0': 'dev-A' } }), stack({ allocations: { 'h0-0': 'dev-B' } })),
    false,
  );
  assert.equal(specChanged(stack({ allocations: { 'h0-0': 'dev-A' } }), stack()), false);
});

test('specChanged ignores the version counter itself', () => {
  assert.equal(specChanged(stack({ version: 1 }), stack({ version: 7 })), false);
});

test('specChanged reports a real change to the desired state', () => {
  assert.equal(specChanged(stack(), stack({}, 'echo changed')), true);
  assert.equal(specChanged(stack(), stack({ image: 'oci://registry.example.com/unit:2' })), true);
});
