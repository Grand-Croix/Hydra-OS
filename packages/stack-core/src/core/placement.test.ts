import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkPlacementConstraints, solvePlacement } from './placement.js';
import { buildState } from './reconciler.js';
import type { Stack, TopologyConstraint } from './schema.js';
import type { HostInstance } from './topology.js';

const CLOCK = { now: () => 0 };

function makeHost(id: string, overrides: Partial<HostInstance['attrs']> = {}): HostInstance {
  return {
    id,
    name: `node-${id}`,
    roles: ['worker'],
    provisioned: true,
    image: 'ubuntu:22.04',
    sshKeyIds: [],
    sshKeys: [],
    attrs: {
      name: `node-${id}`,
      ip: '10.0.0.10',
      gpuCount: '8',
      gpuModel: 'H100-SXM',
      numaNodes: '8',
      nvlinkPeers: '7',
      cpuCount: '112',
      memoryGiB: '2048',
      nic: 'mlx5_0',
      networkIp: '10.10.0.10',
      networkNumaNode: '0',
      rdma: 'true',
      mtu: '9000',
      ...overrides,
    },
  };
}

function twoGpuHosts(): HostInstance[] {
  return [
    makeHost('h0', { nvlinkPeers: '7', networkNumaNode: '0', networkIp: '10.10.1.1', nic: 'mlx5_0', rdma: 'true' }),
    makeHost('h1', { nvlinkPeers: '7', networkNumaNode: '0', networkIp: '10.10.1.2', nic: 'mlx5_1', rdma: 'true' }),
  ];
}

function makeStack(constraints: TopologyConstraint[], gpuProfile = true): Stack {
  return {
    apiVersion: 'brokkr.io/v1alpha1',
    kind: 'Stack',
    metadata: { name: 'test-comp', datacenter: 'dc1', tenant: 't1' },
    spec: {
      hosts: [
        {
          provisionCount: 2,
          profile: gpuProfile ? 'h100-sxm' : 'cpu-standard',
          image: 'ubuntu:22.04',
          roles: ['worker'],
          topologyConstraints: constraints,
        },
      ],
      roles: {
        worker: {
          faultDomain: 'worker',
          minHealthy: 0,
          steps: [
            {
              name: 'run',
              executor: 'bash',
              image: 'registry.example.com/worker:latest',
            },
          ],
        },
      },
    },
  };
}

test('checkPlacementConstraints: empty constraints → ok', () => {
  const result = checkPlacementConstraints(twoGpuHosts(), []);
  assert.equal(result.ok, true);
  assert.deepEqual(result.violations, []);
});

test('NVLinkDomain/same: satisfied when nvlinkPeers > 0 and uniform', () => {
  const instances = twoGpuHosts();
  const result = checkPlacementConstraints(instances, [{ kind: 'NVLinkDomain', require: 'same' }]);
  assert.equal(result.ok, true, 'should be ok');
  assert.equal(result.violations.length, 0);
});

test('NVLinkDomain/same: error when an instance has nvlinkPeers=0', () => {
  const instances = [makeHost('h0', { nvlinkPeers: '7' }), makeHost('h1', { nvlinkPeers: '0' })];
  const result = checkPlacementConstraints(instances, [{ kind: 'NVLinkDomain', require: 'same' }]);
  assert.equal(result.ok, false);
  assert.equal(result.violations.length, 1);
  assert.equal(result.violations[0].severity, 'error');
  assert.match(result.violations[0].message, /nvlinkPeers=0/);
});

test('NVLinkDomain/same: error when nvlinkPeers counts differ', () => {
  const instances = [makeHost('h0', { nvlinkPeers: '7' }), makeHost('h1', { nvlinkPeers: '3' })];
  const result = checkPlacementConstraints(instances, [{ kind: 'NVLinkDomain', require: 'same' }]);
  assert.equal(result.ok, false);
  const v = result.violations[0];
  assert.equal(v.severity, 'error');
  assert.match(v.message, /different nvlinkPeers/);
});

test('NUMANode/same: satisfied when all instances share one NUMA node', () => {
  const instances = [makeHost('h0', { networkNumaNode: '2' }), makeHost('h1', { networkNumaNode: '2' })];
  const result = checkPlacementConstraints(instances, [{ kind: 'NUMANode', require: 'same' }]);
  assert.equal(result.ok, true);
  assert.equal(result.violations.length, 0);
});

test('NUMANode/same: error when instances span NUMA nodes', () => {
  const instances = [makeHost('h0', { networkNumaNode: '0' }), makeHost('h1', { networkNumaNode: '4' })];
  const result = checkPlacementConstraints(instances, [{ kind: 'NUMANode', require: 'same' }]);
  assert.equal(result.ok, false);
  assert.equal(result.violations[0].severity, 'error');
});

test('NUMANode/local: warning (not error) when NUMA nodes differ', () => {
  const instances = [makeHost('h0', { networkNumaNode: '0' }), makeHost('h1', { networkNumaNode: '3' })];
  const result = checkPlacementConstraints(instances, [{ kind: 'NUMANode', require: 'local' }]);
  assert.equal(result.ok, true, 'NUMANode/local mismatch must not be a hard error');
  assert.equal(result.violations.length, 1);
  assert.equal(result.violations[0].severity, 'warning');
  assert.match(result.violations[0].message, /advisory/);
});

test('Network/same: satisfied when all instances on same /24 subnet', () => {
  const instances = [
    makeHost('h0', { networkIp: '10.10.5.1', rdma: 'false' }),
    makeHost('h1', { networkIp: '10.10.5.2', rdma: 'false' }),
  ];
  const result = checkPlacementConstraints(instances, [{ kind: 'Network', name: 'storage-net', require: 'same' }]);
  assert.equal(result.ok, true);
  assert.equal(result.violations.length, 0);
});

test('Network/same: error when instances are on different /24 subnets', () => {
  const instances = [makeHost('h0', { networkIp: '10.10.1.1' }), makeHost('h1', { networkIp: '10.10.2.1' })];
  const result = checkPlacementConstraints(instances, [{ kind: 'Network', name: 'storage-net', require: 'same' }]);
  assert.equal(result.ok, false);
  assert.match(result.violations[0].message, /different \/24 subnets/);
});

test('Network/nonBlocking: error when an instance lacks RDMA', () => {
  const instances = [
    makeHost('h0', { networkIp: '10.10.5.1', rdma: 'true' }),
    makeHost('h1', { networkIp: '10.10.5.2', rdma: 'false' }),
  ];
  const result = checkPlacementConstraints(instances, [{ kind: 'Network', name: 'ib-net', require: 'nonBlocking' }]);
  assert.equal(result.ok, false);
  assert.ok(result.violations.some((v) => /non-blocking fabric requires RDMA/.test(v.message)));
});

test('Fabric/same: satisfied when all instances share the same NIC family', () => {
  const instances = [makeHost('h0', { nic: 'mlx5_0' }), makeHost('h1', { nic: 'mlx5_3' })];
  const result = checkPlacementConstraints(instances, [{ kind: 'Fabric', require: 'same' }]);
  assert.equal(result.ok, true);
  assert.equal(result.violations.length, 0);
});

test('Fabric/same: error when instances have different NIC families', () => {
  const instances = [makeHost('h0', { nic: 'mlx5_0' }), makeHost('h1', { nic: 'ib0' })];
  const result = checkPlacementConstraints(instances, [{ kind: 'Fabric', require: 'same' }]);
  assert.equal(result.ok, false);
  assert.match(result.violations[0].message, /different fabric adapters/);
});

test('Fabric/same: satisfied when InfiniBand ports differ only by port number', () => {
  const instances = [makeHost('h0', { nic: 'ib0' }), makeHost('h1', { nic: 'ib1' })];
  const result = checkPlacementConstraints(instances, [{ kind: 'Fabric', require: 'same' }]);
  assert.equal(result.ok, true);
});

test('Fabric/nonBlocking: error when an instance lacks RDMA', () => {
  const instances = [makeHost('h0', { nic: 'mlx5_0', rdma: 'true' }), makeHost('h1', { nic: 'mlx5_1', rdma: 'false' })];
  const result = checkPlacementConstraints(instances, [{ kind: 'Fabric', require: 'nonBlocking' }]);
  assert.equal(result.ok, false);
  assert.ok(result.violations.some((v) => /non-blocking fabric requires RDMA/.test(v.message)));
});

test('multiple constraints: violations accumulated across all checks', () => {
  const instances = [
    makeHost('h0', { nvlinkPeers: '0', networkNumaNode: '0' }),
    makeHost('h1', { nvlinkPeers: '0', networkNumaNode: '4' }),
  ];
  const result = checkPlacementConstraints(instances, [
    { kind: 'NVLinkDomain', require: 'same' },
    { kind: 'NUMANode', require: 'same' },
  ]);
  assert.equal(result.ok, false);
  assert.ok(result.violations.length >= 2, `expected >=2 violations, got ${result.violations.length}`);
});

test('solvePlacement: reports violations for a provisionCount group with GPU constraint', () => {
  const comp = makeStack([{ kind: 'NVLinkDomain', require: 'same' }], true);
  const instances = [
    makeHost('test-comp-h0-0', { nvlinkPeers: '0' }),
    makeHost('test-comp-h0-1', { nvlinkPeers: '0' }),
  ];
  const result = solvePlacement(comp, instances);
  assert.equal(result.ok, false);
  assert.equal(result.violations[0].hostSpecIndex, 0);
  assert.match(result.violations[0].message, /nvlinkPeers=0/);
});

test('solvePlacement: rentalId hosts (no constraints) → ok', () => {
  const comp: Stack = {
    apiVersion: 'brokkr.io/v1alpha1',
    kind: 'Stack',
    metadata: { name: 'rental-comp', datacenter: 'dc1', tenant: 't1' },
    spec: {
      hosts: [{ rentalId: 'host-abc', image: 'ubuntu:22.04', roles: ['worker'] }],
      roles: {
        worker: {
          faultDomain: 'worker',
          minHealthy: 0,
          steps: [{ name: 'run', executor: 'bash', image: 'registry.example.com/w:1' }],
        },
      },
    },
  };
  const instances = [makeHost('host-abc')];
  const result = solvePlacement(comp, instances);
  assert.equal(result.ok, true);
  assert.equal(result.violations.length, 0);
});

test('buildState: throws PlacementError when hard constraints are violated', () => {
  const comp = makeStack([{ kind: 'NVLinkDomain', require: 'same' }], false);
  assert.throws(
    () => buildState(comp, CLOCK),
    (err: unknown) => {
      assert.ok(err instanceof Error, 'should throw an Error');
      assert.match(err.message, /placement constraint validation/);
      assert.match(err.message, /NVLinkDomain/);
      return true;
    },
  );
});

test('buildState: succeeds when GPU host satisfies NVLinkDomain/same', () => {
  const comp = makeStack([{ kind: 'NVLinkDomain', require: 'same' }], true);
  const state = buildState(comp, CLOCK);
  assert.ok(state.hosts.length > 0, 'host instances should be created');
  for (const h of state.hosts) {
    assert.ok(parseInt(h.attrs.nvlinkPeers, 10) > 0, `host ${h.id} should have nvlinkPeers > 0`);
  }
});
