import assert from 'node:assert/strict';
import { test } from 'node:test';

import { collapseStacks } from './collapse.js';
import type { Stack } from './schema.js';

function provider(): Stack {
  return {
    apiVersion: 'brokkr.io/v1alpha1',
    kind: 'Stack',
    metadata: { name: 'db-stack', datacenter: 'dc1', tenant: 't1' },
    spec: {
      capabilities: [
        {
          kind: 'Database',
          name: 'primary',
          version: 1,
          exports: { endpoint: { kind: 'output', role: 'db', step: 'init', output: 'url' } },
        },
      ],
      hosts: [{ rentalId: 'db-1', image: 'debian-12', roles: ['db'] }],
      roles: {
        db: {
          faultDomain: 'db',
          minHealthy: 0,
          steps: [{ name: 'init', executor: 'bash', command: 'echo url', outputs: [{ name: 'url', path: 'out/url' }] }],
        },
      },
    },
  };
}

function consumer(path: string): Stack {
  return {
    apiVersion: 'brokkr.io/v1alpha1',
    kind: 'Stack',
    metadata: { name: 'app-stack', datacenter: 'dc1', tenant: 't1' },
    spec: {
      requires: [{ kind: 'Database', reference: 'db', claimRef: { kind: 'Database', name: 'primary' } }],
      hosts: [{ rentalId: 'app-1', image: 'debian-12', roles: ['app'] }],
      roles: {
        app: {
          faultDomain: 'app',
          minHealthy: 0,
          steps: [
            {
              name: 'run',
              executor: 'bash',
              command: 'echo app',
              inputs: [{ name: 'endpoint', from: { kind: 'required', reference: 'db', path } }],
            },
          ],
        },
      },
    },
  };
}

test('collapse wires a surface.-prefixed required input to the in-set provider output', () => {
  const result = collapseStacks([provider(), consumer('surface.endpoint')], { name: 'unit' });

  assert.equal(result.ok, true, result.errors.join('; '));
  const step = result.collapsed?.spec.roles.app.steps[0];
  assert.deepEqual(step?.inputs?.[0]?.from, { kind: 'output', role: 'db', step: 'init', output: 'url' });
  assert.deepEqual(result.collapsed?.spec.roles.app.dependsOn, ['db']);
});

test('collapse reports the bare surface name when the provider does not export it', () => {
  const result = collapseStacks([provider(), consumer('surface.missing')], { name: 'unit' });

  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.includes('exports no surface "missing"')));
});
