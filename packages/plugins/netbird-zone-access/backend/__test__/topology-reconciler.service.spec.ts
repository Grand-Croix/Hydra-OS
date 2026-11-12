import { Logger, NotFoundException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { NetbirdZoneAccessConfig } from '../../schemas';
import type { BrokkrStateReader } from '../brokkr-state.reader';
import type { NetbirdApiClient } from '../netbird-api.client';
import type { LedgerRepository } from '../netbird-ledger.repository';
import { TopologyReconcilerService } from '../netbird-topology-reconciler.service';
import type { NetworkResourceRepository } from '../network-resource.repository';

const CONFIG: NetbirdZoneAccessConfig = {
  apiBaseUrl: 'https://api.netbird.io',
  apiToken: 'token',
  sharedGroupBridges: 'Brokkr Bridges',
  sharedGroupSupport: 'Support Agents',
  sharedGroupHosts: 'Marketplace Hosts',
  sharedGroupHydraAdmins: 'Hydra-Admins',
};

const ZONE = {
  id: '11111111-1111-1111-1111-111111111111',
  name: 'zone-a',
  uuidSuffix: 'a1b2c3',
  networkType: 'FLAT' as const,
  deletedAt: null,
};
const VPC_ZONE = { ...ZONE, networkType: 'VPC' as const };
const ORG = '99999999-9999-4999-8999-999999999999';

const SHARED_GROUPS = [
  { id: 'grp-bridges', name: 'Brokkr Bridges' },
  { id: 'grp-support', name: 'Support Agents' },
  { id: 'grp-hosts', name: 'Marketplace Hosts' },
  { id: 'grp-hydra', name: 'Hydra-Admins' },
];

function makeNetbird() {
  return {
    listAccounts: vi.fn().mockResolvedValue([]),
    listGroups: vi.fn().mockResolvedValue(SHARED_GROUPS),
    listNetworks: vi.fn().mockResolvedValue([]),
    listPolicies: vi.fn().mockResolvedValue([]),
    updateGroup: vi.fn(async (group: { id: string }, name: string) => ({ id: group.id, name })),
    updateNetwork: vi.fn(async (id: string, name: string) => ({ id, name })),
    updatePolicy: vi.fn(async (id: string, spec: { name: string }) => ({ id, name: spec.name, enabled: true })),
    createGroup: vi.fn(async (name: string) => ({ id: `new-${name}`, name })),
    deleteGroup: vi.fn().mockResolvedValue(undefined),
    createNetwork: vi.fn(async (name: string) => ({ id: 'net-1', name })),
    deleteNetwork: vi.fn().mockResolvedValue(undefined),
    createRouter: vi.fn().mockResolvedValue({ id: 'router-1' }),
    deleteRouter: vi.fn().mockResolvedValue(undefined),
    createNetworkResource: vi.fn(async (_networkId: string, _name: string, address: string, _groups: string[]) => ({
      id: `res-${address}`,
      address,
    })),
    listNetworkResources: vi.fn().mockResolvedValue([]),
    updateNetworkResource: vi.fn(
      async (_networkId: string, id: string, name: string, address: string, _groups: string[]) => ({
        id,
        name,
        address,
        groups: [],
      }),
    ),
    deleteNetworkResource: vi.fn().mockResolvedValue(undefined),
    createPolicy: vi.fn(
      async (spec: { name: string; rules: Array<{ sources: string[]; destinations: string[] }> }) => ({
        id: `pol-${spec.name}`,
        name: spec.name,
        enabled: true,
      }),
    ),
    deletePolicy: vi.fn().mockResolvedValue(undefined),
    createSetupKey: vi.fn(),
    deleteSetupKey: vi.fn(),
  };
}

function asPrefixes(cidrs: string[], role: 'MANAGEMENT' | 'COMMON') {
  return cidrs.map((cidr) => ({ cidr, role }));
}

function makeState(overrides: { zones?: unknown[]; management?: string[]; vpc?: string[] } = {}) {
  return {
    assertZoneOwnedBy: vi.fn().mockResolvedValue(undefined),
    getActiveZones: vi.fn().mockResolvedValue(overrides.zones ?? [ZONE]),
    getZoneById: vi.fn(
      async (id: string) => (overrides.zones ?? [ZONE]).find((zone) => (zone as { id: string }).id === id) ?? null,
    ),
    getZoneManagementPrefixes: vi
      .fn()
      .mockResolvedValue(asPrefixes(overrides.management ?? ['10.0.0.0/24'], 'MANAGEMENT')),
    getZoneVpcSubnets: vi.fn().mockResolvedValue(asPrefixes(overrides.vpc ?? [], 'COMMON')),
  };
}

function makeLedger(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    store,
    get: vi.fn(async (_zoneId: string, kind: string) =>
      store.has(kind)
        ? {
            id: `ledger-${kind}`,
            zoneId: _zoneId,
            kind,
            externalId: store.get(kind)!,
            createdAt: new Date(),
            updatedAt: new Date(),
          }
        : null,
    ),
    listAll: vi.fn(async () =>
      [...store.entries()].map(([kind, externalId]) => ({
        id: `ledger-${kind}`,
        zoneId: ZONE.id,
        kind,
        externalId,
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
    ),
    upsert: vi.fn(async (_zoneId: string, kind: string, externalId: string) => {
      store.set(kind, externalId);
      return { id: `ledger-${kind}`, zoneId: _zoneId, kind, externalId, createdAt: new Date(), updatedAt: new Date() };
    }),
    delete: vi.fn(async (_zoneId: string, kind: string) => {
      store.delete(kind);
    }),
  };
}

function makeNetworkResources(initial: Array<{ address: string; externalId: string }> = []) {
  const store = new Map<string, string>(initial.map((r) => [r.address, r.externalId]));
  return {
    store,
    listByZone: vi.fn(async (zoneId: string) =>
      [...store.entries()].map(([address, externalId]) => ({ zoneId, address, externalId })),
    ),
    upsert: vi.fn(async (_zoneId: string, address: string, externalId: string) => {
      store.set(address, externalId);
    }),
    delete: vi.fn(async (_zoneId: string, address: string) => {
      store.delete(address);
    }),
  };
}

function build(
  netbird: ReturnType<typeof makeNetbird>,
  state: ReturnType<typeof makeState>,
  ledger: ReturnType<typeof makeLedger>,
  resources: ReturnType<typeof makeNetworkResources> = makeNetworkResources(),
  config: NetbirdZoneAccessConfig = CONFIG,
) {
  return new TopologyReconcilerService(
    netbird as unknown as NetbirdApiClient,
    state as unknown as BrokkrStateReader,
    ledger as unknown as LedgerRepository,
    resources as unknown as NetworkResourceRepository,
    config,
  );
}

describe('TopologyReconcilerService', () => {
  let netbird: ReturnType<typeof makeNetbird>;

  beforeEach(() => {
    netbird = makeNetbird();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('creates the full per-zone object set from an empty ledger', async () => {
    const service = build(netbird, makeState(), makeLedger());

    const result = await service.reconcileZone(ZONE.id);

    expect(netbird.createGroup).toHaveBeenCalledWith('Brokkr Zone (a1b2c3) - zone-a');
    expect(netbird.createGroup).toHaveBeenCalledWith('Brokkr Zone Bridges (a1b2c3) - zone-a');
    expect(netbird.createGroup).toHaveBeenCalledWith('Brokkr Zone Hosts (a1b2c3) - zone-a');
    expect(netbird.createNetwork).toHaveBeenCalledOnce();
    expect(netbird.createRouter).toHaveBeenCalledWith('net-1', 'new-Brokkr Zone Bridges (a1b2c3) - zone-a');
    expect(netbird.createNetworkResource).toHaveBeenCalledWith('net-1', '(a1b2c3) Management', '10.0.0.0/24', [
      'new-Brokkr Zone Hosts (a1b2c3) - zone-a',
      'grp-support',
    ]);
    expect(netbird.createPolicy).toHaveBeenCalledTimes(2);
    expect(result.tornDown).toBe(false);
    expect(result.createdKinds).toEqual(
      expect.arrayContaining([
        'zoneGroup',
        'bridgeGroup',
        'hostsGroup',
        'network',
        'router',
        'networkResource',
        'policyBridgeHosts',
        'policySupport',
      ]),
    );
    expect(result.createdKinds).not.toContain('policyHydraAdmins');
  });

  it('targets Support policy at the bridge and hosts groups, not the zone group', async () => {
    const service = build(netbird, makeState(), makeLedger());

    await service.reconcileZone(ZONE.id);

    const supportSpec = netbird.createPolicy.mock.calls
      .map((call) => call[0])
      .find((spec) => spec.name === 'Brokkr Zone Support (a1b2c3) - zone-a');
    expect(supportSpec?.rules[0]?.sources).toEqual(['grp-support']);
    expect(supportSpec?.rules[0]?.destinations).toEqual([
      'new-Brokkr Zone Bridges (a1b2c3) - zone-a',
      'new-Brokkr Zone Hosts (a1b2c3) - zone-a',
    ]);
  });

  it('takes every listed support group as a source and skips a name NetBird does not have', async () => {
    const twoSources = { ...CONFIG, sharedGroupSupport: 'Support Agents, support, absent, support' };
    netbird.listGroups.mockResolvedValue([...SHARED_GROUPS, { id: 'grp-support-people', name: 'support' }]);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const service = build(netbird, makeState(), makeLedger(), undefined, twoSources);

    await service.reconcileZone(ZONE.id);

    const supportSpec = netbird.createPolicy.mock.calls
      .map((call) => call[0])
      .find((spec) => spec.name === 'Brokkr Zone Support (a1b2c3) - zone-a');
    expect(supportSpec?.rules[0]?.sources).toEqual(['grp-support', 'grp-support-people']);
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('absent'));
  });

  it('throws and creates nothing when no listed support group exists', async () => {
    netbird.listGroups.mockResolvedValue(SHARED_GROUPS.filter((g) => g.name !== 'Support Agents'));
    const service = build(netbird, makeState(), makeLedger());

    await expect(service.reconcileZone(ZONE.id)).rejects.toThrow("No shared NetBird group found for 'Support Agents'");
    expect(netbird.createPolicy).not.toHaveBeenCalled();
  });

  it('creates the Hydra-Admins policy into the zone group only for VPC zones', async () => {
    const vpcZone = { ...ZONE, networkType: 'VPC' as const };
    const service = build(netbird, makeState({ zones: [vpcZone] }), makeLedger());

    const result = await service.reconcileZone(ZONE.id);

    const hydraSpec = netbird.createPolicy.mock.calls
      .map((call) => call[0])
      .find((spec) => spec.name === 'Brokkr Zone Hydra-Admins (a1b2c3) - zone-a');
    expect(hydraSpec?.rules[0]?.sources).toEqual(['grp-hydra']);
    expect(hydraSpec?.rules[0]?.destinations).toEqual(['new-Brokkr Zone (a1b2c3) - zone-a']);
    expect(result.createdKinds).toContain('policyHydraAdmins');
  });

  it('creates no Hydra-Admins policy for a FLAT zone', async () => {
    const service = build(netbird, makeState(), makeLedger());

    const result = await service.reconcileZone(ZONE.id);

    const names = netbird.createPolicy.mock.calls.map((call) => call[0].name);
    expect(names).not.toContain('Brokkr Zone Hydra-Admins (a1b2c3) - zone-a');
    expect(result.createdKinds).not.toContain('policyHydraAdmins');
  });

  it('deletes a ledgered Hydra-Admins policy when the zone is no longer VPC', async () => {
    const ledger = makeLedger({
      zoneGroup: 'grp-zone',
      bridgeGroup: 'grp-bridge',
      hostsGroup: 'grp-hosts',
      network: 'net-1',
      router: 'router-1',
      policyBridgeHosts: 'pol-1',
      policySupport: 'pol-2',
      policyHydraAdmins: 'pol-3',
    });
    const service = build(netbird, makeState(), ledger);

    const result = await service.reconcileZone(ZONE.id);

    expect(netbird.deletePolicy).toHaveBeenCalledWith('pol-3');
    expect(ledger.delete).toHaveBeenCalledWith(ZONE.id, 'policyHydraAdmins');
    expect(result.deletedKinds).toContain('policyHydraAdmins');
    expect(result.tornDown).toBe(false);
  });

  it('ignores an already-missing Hydra-Admins policy when cleaning up a non-VPC zone', async () => {
    netbird.deletePolicy.mockRejectedValue(new NotFoundException('gone'));
    const ledger = makeLedger({
      zoneGroup: 'grp-zone',
      bridgeGroup: 'grp-bridge',
      hostsGroup: 'grp-hosts',
      network: 'net-1',
      router: 'router-1',
      policyBridgeHosts: 'pol-1',
      policySupport: 'pol-2',
      policyHydraAdmins: 'pol-3',
    });
    const service = build(netbird, makeState(), ledger);

    const result = await service.reconcileZone(ZONE.id);

    expect(ledger.delete).toHaveBeenCalledWith(ZONE.id, 'policyHydraAdmins');
    expect(result.deletedKinds).toContain('policyHydraAdmins');
  });

  it('merges management prefixes and VPC subnets into network resources for a VPC zone', async () => {
    const vpcZone = { ...ZONE, networkType: 'VPC' as const };
    const state = makeState({
      zones: [vpcZone],
      management: ['10.0.0.0/24'],
      vpc: ['192.168.0.0/24', '172.16.0.0/24'],
    });
    const service = build(netbird, state, makeLedger());

    await service.reconcileZone(ZONE.id);

    expect(state.getZoneVpcSubnets).toHaveBeenCalledWith(ZONE.id);
    expect(netbird.createNetworkResource).toHaveBeenCalledWith('net-1', '(a1b2c3) Management', '10.0.0.0/24', [
      'new-Brokkr Zone Hosts (a1b2c3) - zone-a',
      'grp-support',
    ]);
    expect(netbird.createNetworkResource).toHaveBeenCalledWith('net-1', '(a1b2c3) Common', '192.168.0.0/24', [
      'new-Brokkr Zone (a1b2c3) - zone-a',
      'grp-support',
    ]);
    expect(netbird.createNetworkResource).toHaveBeenCalledWith('net-1', '(a1b2c3) Common', '172.16.0.0/24', [
      'new-Brokkr Zone (a1b2c3) - zone-a',
      'grp-support',
    ]);
    expect(netbird.createNetworkResource).toHaveBeenCalledTimes(3);
  });

  it('resolves shared groups by name without creating or deleting them', async () => {
    const service = build(netbird, makeState(), makeLedger());

    await service.reconcileZone(ZONE.id);

    expect(netbird.listGroups).toHaveBeenCalled();
    for (const call of netbird.createGroup.mock.calls) {
      expect(SHARED_GROUPS.map((g) => g.name)).not.toContain(call[0]);
    }
    expect(netbird.deleteGroup).not.toHaveBeenCalled();
  });

  it('throws and creates nothing when a required shared group is missing from NetBird', async () => {
    netbird.listGroups.mockResolvedValue([
      { id: 'grp-support', name: 'Support Agents' },
      { id: 'grp-hosts', name: 'Marketplace Hosts' },
      { id: 'grp-hydra', name: 'Hydra-Admins' },
    ]);
    const service = build(netbird, makeState(), makeLedger());

    await expect(service.reconcileZone(ZONE.id)).rejects.toThrow("Shared NetBird group 'Brokkr Bridges' not found");
    expect(netbird.createGroup).not.toHaveBeenCalled();
  });

  it('is idempotent: a converged ledger performs zero creates or deletes', async () => {
    const converged = makeLedger({
      zoneGroup: 'g-zone',
      bridgeGroup: 'g-bridge',
      hostsGroup: 'g-hosts',
      network: 'net-1',
      router: 'router-1',
      policyBridgeHosts: 'pol-1',
      policySupport: 'pol-2',
      policyHydraAdmins: 'pol-3',
    });
    const resources = makeNetworkResources([{ address: '10.0.0.0/24', externalId: 'res-1' }]);
    const service = build(netbird, makeState({ zones: [VPC_ZONE] }), converged, resources);

    const result = await service.reconcileZone(ZONE.id);

    expect(netbird.createGroup).not.toHaveBeenCalled();
    expect(netbird.createNetwork).not.toHaveBeenCalled();
    expect(netbird.createRouter).not.toHaveBeenCalled();
    expect(netbird.createNetworkResource).not.toHaveBeenCalled();
    expect(netbird.createPolicy).not.toHaveBeenCalled();
    expect(netbird.deleteGroup).not.toHaveBeenCalled();
    expect(result.createdKinds).toEqual([]);
    expect(result.updatedKinds).toEqual([]);
  });

  it('renames ledgered groups and the network after a zone rename, keeping group peers and resources', async () => {
    const converged = makeLedger({
      zoneGroup: 'g-zone',
      bridgeGroup: 'g-bridge',
      hostsGroup: 'g-hosts',
      network: 'net-1',
      router: 'router-1',
      policyBridgeHosts: 'pol-1',
      policySupport: 'pol-2',
    });
    const staleBridgeGroup = {
      id: 'g-bridge',
      name: 'Brokkr Zone Bridges (a1b2c3) - old-name',
      peers: [{ id: 'peer-1' }, 'peer-2'],
      resources: [{ id: 'res-x', type: 'subnet' }],
    };
    netbird.listGroups.mockResolvedValue([
      ...SHARED_GROUPS,
      { id: 'g-zone', name: 'Brokkr Zone (a1b2c3) - zone-a', peers: null },
      staleBridgeGroup,
      { id: 'g-hosts', name: 'Brokkr Zone Hosts (a1b2c3) - zone-a' },
    ]);
    netbird.listNetworks.mockResolvedValue([{ id: 'net-1', name: 'Brokkr Zone (a1b2c3) - old-name' }]);
    const resources = makeNetworkResources([{ address: '10.0.0.0/24', externalId: 'res-1' }]);
    const service = build(netbird, makeState(), converged, resources);

    const result = await service.reconcileZone(ZONE.id);

    expect(netbird.updateGroup).toHaveBeenCalledOnce();
    expect(netbird.updateGroup).toHaveBeenCalledWith(staleBridgeGroup, 'Brokkr Zone Bridges (a1b2c3) - zone-a', [
      'peer-1',
      'peer-2',
    ]);
    expect(netbird.updateNetwork).toHaveBeenCalledWith('net-1', 'Brokkr Zone (a1b2c3) - zone-a');
    expect(result.updatedKinds).toEqual(['bridgeGroup', 'network']);
  });

  it('rewrites a ledgered policy that was edited in NetBird and leaves a matching one alone', async () => {
    const converged = makeLedger({
      zoneGroup: 'g-zone',
      bridgeGroup: 'g-bridge',
      hostsGroup: 'g-hosts',
      network: 'net-1',
      router: 'router-1',
      policyBridgeHosts: 'pol-1',
      policySupport: 'pol-2',
    });
    const rule = { enabled: true, action: 'accept', bidirectional: true, protocol: 'all' };
    netbird.listPolicies.mockResolvedValue([
      {
        id: 'pol-1',
        name: 'Brokkr Zone Bridges to Hosts (a1b2c3) - zone-a',
        enabled: true,
        rules: [
          {
            ...rule,
            sources: [{ id: 'grp-bridges' }, { id: 'g-bridge' }],
            destinations: ['grp-hosts', 'g-hosts'],
          },
        ],
      },
      {
        id: 'pol-2',
        name: 'Brokkr Zone Support (a1b2c3) - zone-a',
        enabled: true,
        rules: [{ ...rule, sources: ['grp-support', 'grp-hydra'], destinations: ['g-bridge', 'g-hosts'] }],
      },
    ]);
    const resources = makeNetworkResources([{ address: '10.0.0.0/24', externalId: 'res-1' }]);
    const service = build(netbird, makeState(), converged, resources);

    const result = await service.reconcileZone(ZONE.id);

    expect(netbird.updatePolicy).toHaveBeenCalledOnce();
    expect(netbird.updatePolicy).toHaveBeenCalledWith(
      'pol-2',
      expect.objectContaining({ rules: [expect.objectContaining({ sources: ['grp-support'] })] }),
    );
    expect(result.updatedKinds).toEqual(['policySupport']);
  });

  it('puts management prefixes in the hosts group and VPC subnets in the zone group', async () => {
    const service = build(
      netbird,
      makeState({ zones: [VPC_ZONE], management: ['10.0.0.0/24'], vpc: ['192.168.0.0/24'] }),
      makeLedger(),
    );

    await service.reconcileZone(ZONE.id);

    const groupsByAddress = Object.fromEntries(
      netbird.createNetworkResource.mock.calls.map((call) => [call[2], call[3]]),
    );
    expect(groupsByAddress).toEqual({
      '10.0.0.0/24': ['new-Brokkr Zone Hosts (a1b2c3) - zone-a', 'grp-support'],
      '192.168.0.0/24': ['new-Brokkr Zone (a1b2c3) - zone-a', 'grp-support'],
    });
  });

  it('tears down per-zone objects in dependency order but never shared groups', async () => {
    const populated = makeLedger({
      zoneGroup: 'g-zone',
      bridgeGroup: 'g-bridge',
      hostsGroup: 'g-hosts',
      network: 'net-1',
      router: 'router-1',
      policyBridgeHosts: 'pol-1',
      policySupport: 'pol-2',
      policyHydraAdmins: 'pol-3',
    });
    const resources = makeNetworkResources([
      { address: '10.0.0.0/24', externalId: 'res-a' },
      { address: '192.168.0.0/24', externalId: 'res-b' },
    ]);
    const service = build(netbird, makeState(), populated, resources);

    const result = await service.teardownZone(ZONE.id);

    expect(netbird.deletePolicy).toHaveBeenCalledWith('pol-1');
    expect(netbird.deletePolicy).toHaveBeenCalledWith('pol-2');
    expect(netbird.deletePolicy).toHaveBeenCalledWith('pol-3');
    expect(netbird.deleteNetworkResource).toHaveBeenCalledWith('net-1', 'res-a');
    expect(netbird.deleteNetworkResource).toHaveBeenCalledWith('net-1', 'res-b');
    expect(netbird.deleteRouter).toHaveBeenCalledWith('net-1', 'router-1');
    expect(netbird.deleteGroup).toHaveBeenCalledWith('g-zone');
    expect(netbird.deleteGroup).toHaveBeenCalledWith('g-bridge');
    expect(netbird.deleteGroup).toHaveBeenCalledWith('g-hosts');

    const deleteOrder = result.deletedKinds;
    expect(deleteOrder.indexOf('policyBridgeHosts')).toBeLessThan(deleteOrder.indexOf('networkResource'));
    expect(deleteOrder.indexOf('networkResource')).toBeLessThan(deleteOrder.indexOf('router'));
    expect(deleteOrder.indexOf('router')).toBeLessThan(deleteOrder.indexOf('network'));
    expect(deleteOrder.indexOf('network')).toBeLessThan(deleteOrder.indexOf('zoneGroup'));

    for (const id of ['grp-bridges', 'grp-support', 'grp-hosts', 'grp-hydra']) {
      expect(netbird.deleteGroup).not.toHaveBeenCalledWith(id);
    }
    expect(populated.store.size).toBe(0);
    expect(result.tornDown).toBe(true);
  });

  it('revokes the ledgered bridge setup key before the rest of the teardown', async () => {
    const populated = makeLedger({
      zoneGroup: 'g-zone',
      bridgeGroup: 'g-bridge',
      hostsGroup: 'g-hosts',
      network: 'net-1',
      router: 'router-1',
      policyBridgeHosts: 'pol-1',
      bridgeSetupKey: 'sk-bridge',
    });
    const service = build(netbird, makeState(), populated);

    const result = await service.teardownZone(ZONE.id);

    expect(netbird.deleteSetupKey).toHaveBeenCalledWith('sk-bridge');
    expect(populated.store.has('bridgeSetupKey')).toBe(false);
    expect(result.deletedKinds.indexOf('bridgeSetupKey')).toBeLessThan(result.deletedKinds.indexOf('zoneGroup'));
    expect(populated.store.size).toBe(0);
  });

  it('clears the bridge setup key ledger row when the key is already gone in NetBird', async () => {
    const populated = makeLedger({ bridgeSetupKey: 'sk-bridge' });
    netbird.deleteSetupKey.mockRejectedValue(new NotFoundException('NetBird resource not found'));
    const service = build(netbird, makeState(), populated);

    const result = await service.teardownZone(ZONE.id);

    expect(result.deletedKinds).toContain('bridgeSetupKey');
    expect(populated.store.has('bridgeSetupKey')).toBe(false);
  });

  it('keeps the bridge setup key ledger row for retry when revocation fails', async () => {
    const populated = makeLedger({ bridgeSetupKey: 'sk-bridge' });
    netbird.deleteSetupKey.mockRejectedValue(new Error('transient outage'));
    const service = build(netbird, makeState(), populated);

    const result = await service.teardownZone(ZONE.id);

    expect(result.deletedKinds).not.toContain('bridgeSetupKey');
    expect(populated.store.has('bridgeSetupKey')).toBe(true);
  });

  it('resumes network-resource creation after a partial failure without duplicating', async () => {
    const state = makeState({ management: ['10.0.0.0/24', '10.0.1.0/24', '10.0.2.0/24'], vpc: [] });
    const ledger = makeLedger();
    const resources = makeNetworkResources();
    netbird.createNetworkResource.mockImplementation(
      async (_networkId: string, _name: string, address: string, _groups: string[]) => {
        if (address === '10.0.1.0/24') throw new Error('boom');
        return { id: `res-${address}`, address };
      },
    );
    const service = build(netbird, state, ledger, resources);

    await expect(service.reconcileZone(ZONE.id)).rejects.toThrow('boom');
    expect([...resources.store.entries()]).toEqual([['10.0.0.0/24', 'res-10.0.0.0/24']]);

    netbird.createNetworkResource.mockImplementation(
      async (_networkId: string, _name: string, address: string, _groups: string[]) => ({
        id: `res-${address}`,
        address,
      }),
    );
    const retry = build(netbird, state, ledger, resources);
    await retry.reconcileZone(ZONE.id);

    const created = netbird.createNetworkResource.mock.calls.map((call) => call[2]);
    expect(created.filter((address) => address === '10.0.0.0/24')).toHaveLength(1);
    expect([...resources.store.entries()]).toEqual([
      ['10.0.0.0/24', 'res-10.0.0.0/24'],
      ['10.0.1.0/24', 'res-10.0.1.0/24'],
      ['10.0.2.0/24', 'res-10.0.2.0/24'],
    ]);
  });

  it('treats a converged network-resource ledger as complete and creates nothing', async () => {
    const state = makeState({ zones: [VPC_ZONE], management: ['10.0.0.0/24', '10.0.1.0/24'], vpc: [] });
    const converged = makeLedger({
      zoneGroup: 'g-zone',
      bridgeGroup: 'g-bridge',
      hostsGroup: 'g-hosts',
      network: 'net-1',
      router: 'router-1',
      policyBridgeHosts: 'pol-1',
      policySupport: 'pol-2',
      policyHydraAdmins: 'pol-3',
    });
    const resources = makeNetworkResources([
      { address: '10.0.0.0/24', externalId: 'res-a' },
      { address: '10.0.1.0/24', externalId: 'res-b' },
    ]);
    const service = build(netbird, state, converged, resources);

    await service.reconcileZone(ZONE.id);

    expect(netbird.createNetworkResource).not.toHaveBeenCalled();
  });

  it('removes stale network resources no longer desired and clears their ledger rows', async () => {
    const state = makeState({ zones: [VPC_ZONE], management: ['10.0.0.0/24'], vpc: [] });
    const converged = makeLedger({
      zoneGroup: 'g-zone',
      bridgeGroup: 'g-bridge',
      hostsGroup: 'g-hosts',
      network: 'net-1',
      router: 'router-1',
      policyBridgeHosts: 'pol-1',
      policySupport: 'pol-2',
      policyHydraAdmins: 'pol-3',
    });
    const resources = makeNetworkResources([
      { address: '10.0.0.0/24', externalId: 'res-keep' },
      { address: '192.168.0.0/24', externalId: 'res-stale' },
    ]);
    const service = build(netbird, state, converged, resources);

    const result = await service.reconcileZone(ZONE.id);

    expect(netbird.createNetworkResource).not.toHaveBeenCalled();
    expect(netbird.deleteNetworkResource).toHaveBeenCalledExactlyOnceWith('net-1', 'res-stale');
    expect([...resources.store.entries()]).toEqual([['10.0.0.0/24', 'res-keep']]);
    expect(result.deletedKinds).toContain('networkResource');
  });

  it('adds the support groups to a ledgered resource whose access groups are stale', async () => {
    const converged = makeLedger({
      zoneGroup: 'g-zone',
      bridgeGroup: 'g-bridge',
      hostsGroup: 'g-hosts',
      network: 'net-1',
      router: 'router-1',
    });
    const resources = makeNetworkResources([{ address: '10.0.0.0/24', externalId: 'res-keep' }]);
    netbird.listNetworkResources.mockResolvedValue([
      { id: 'res-keep', name: '(a1b2c3) Management', address: '10.0.0.0/24', groups: [{ id: 'g-hosts' }] },
    ]);
    const service = build(netbird, makeState(), converged, resources);

    const result = await service.reconcileZone(ZONE.id);

    expect(netbird.createNetworkResource).not.toHaveBeenCalled();
    expect(netbird.updateNetworkResource).toHaveBeenCalledExactlyOnceWith(
      'net-1',
      'res-keep',
      '(a1b2c3) Management',
      '10.0.0.0/24',
      ['g-hosts', 'grp-support'],
    );
    expect(result.updatedKinds).toContain('networkResource');
  });

  it('leaves a ledgered resource alone when its access groups already match', async () => {
    const converged = makeLedger({
      zoneGroup: 'g-zone',
      bridgeGroup: 'g-bridge',
      hostsGroup: 'g-hosts',
      network: 'net-1',
      router: 'router-1',
    });
    const resources = makeNetworkResources([{ address: '10.0.0.0/24', externalId: 'res-keep' }]);
    netbird.listNetworkResources.mockResolvedValue([
      {
        id: 'res-keep',
        name: '(a1b2c3) Management',
        address: '10.0.0.0/24',
        groups: [{ id: 'grp-support' }, { id: 'g-hosts' }],
      },
    ]);
    const service = build(netbird, makeState(), converged, resources);

    const result = await service.reconcileZone(ZONE.id);

    expect(netbird.updateNetworkResource).not.toHaveBeenCalled();
    expect(result.updatedKinds).not.toContain('networkResource');
  });

  it('leaves converged network resources untouched with no create or delete', async () => {
    const state = makeState({ zones: [VPC_ZONE], management: ['10.0.0.0/24'], vpc: [] });
    const converged = makeLedger({
      zoneGroup: 'g-zone',
      bridgeGroup: 'g-bridge',
      hostsGroup: 'g-hosts',
      network: 'net-1',
      router: 'router-1',
      policyBridgeHosts: 'pol-1',
      policySupport: 'pol-2',
      policyHydraAdmins: 'pol-3',
    });
    const resources = makeNetworkResources([{ address: '10.0.0.0/24', externalId: 'res-keep' }]);
    const service = build(netbird, state, converged, resources);

    const result = await service.reconcileZone(ZONE.id);

    expect(netbird.createNetworkResource).not.toHaveBeenCalled();
    expect(netbird.deleteNetworkResource).not.toHaveBeenCalled();
    expect(result.deletedKinds).not.toContain('networkResource');
  });

  it('tolerates a 404 when deleting a stale network resource', async () => {
    const state = makeState({ zones: [VPC_ZONE], management: [], vpc: [] });
    const converged = makeLedger({
      zoneGroup: 'g-zone',
      bridgeGroup: 'g-bridge',
      hostsGroup: 'g-hosts',
      network: 'net-1',
      router: 'router-1',
      policyBridgeHosts: 'pol-1',
      policySupport: 'pol-2',
      policyHydraAdmins: 'pol-3',
    });
    const resources = makeNetworkResources([{ address: '10.0.0.0/24', externalId: 'res-gone' }]);
    netbird.deleteNetworkResource.mockRejectedValue(new NotFoundException('NetBird resource not found'));
    const service = build(netbird, state, converged, resources);

    const result = await service.reconcileZone(ZONE.id);

    expect(resources.store.size).toBe(0);
    expect(result.deletedKinds).toContain('networkResource');
  });

  it('reconcileAll resolves shared groups once across all zones', async () => {
    const state = makeState({
      zones: [ZONE, { ...ZONE, id: '22222222-2222-2222-2222-222222222222', name: 'zone-b' }],
    });
    const service = build(netbird, state, makeLedger());

    await service.reconcileAll();

    expect(netbird.listGroups).toHaveBeenCalledOnce();
    expect(netbird.listNetworks).toHaveBeenCalledOnce();
    expect(netbird.listPolicies).toHaveBeenCalledOnce();
  });

  it('reconcileZoneForOrg resolves shared groups on-demand for the single-zone path', async () => {
    const service = build(netbird, makeState(), makeLedger());

    await service.reconcileZoneForOrg(ZONE.id, ORG);

    expect(netbird.listGroups).toHaveBeenCalledOnce();
    expect(netbird.createGroup).toHaveBeenCalled();
  });

  it('continues tearing down remaining kinds when one delete throws', async () => {
    const populated = makeLedger({
      zoneGroup: 'g-zone',
      bridgeGroup: 'g-bridge',
      hostsGroup: 'g-hosts',
      network: 'net-1',
      router: 'router-1',
      policyBridgeHosts: 'pol-1',
      policySupport: 'pol-2',
      policyHydraAdmins: 'pol-3',
    });
    const resources = makeNetworkResources([{ address: '10.0.0.0/24', externalId: 'res-a' }]);
    netbird.deletePolicy.mockImplementation(async (id: string) => {
      if (id === 'pol-1') throw new Error('boom');
    });
    const service = build(netbird, makeState(), populated, resources);

    const result = await service.teardownZone(ZONE.id);

    expect(netbird.deletePolicy).toHaveBeenCalledWith('pol-2');
    expect(netbird.deletePolicy).toHaveBeenCalledWith('pol-3');
    expect(netbird.deleteNetworkResource).toHaveBeenCalledWith('net-1', 'res-a');
    expect(netbird.deleteRouter).toHaveBeenCalledWith('net-1', 'router-1');
    expect(netbird.deleteGroup).toHaveBeenCalledWith('g-zone');
    expect(result.deletedKinds).not.toContain('policyBridgeHosts');
    expect(populated.store.has('policyBridgeHosts')).toBe(true);
    expect(populated.store.has('policySupport')).toBe(false);
    expect(populated.store.has('network')).toBe(false);
    expect(result.tornDown).toBe(true);
  });

  it('treats a NotFound delete as success and clears the ledger row', async () => {
    const populated = makeLedger({ network: 'net-1', router: 'router-1' });
    netbird.deleteRouter.mockRejectedValue(new NotFoundException('NetBird resource not found'));
    const service = build(netbird, makeState(), populated);

    const result = await service.teardownZone(ZONE.id);

    expect(result.deletedKinds).toContain('router');
    expect(populated.store.has('router')).toBe(false);
    expect(populated.store.has('network')).toBe(false);
  });

  it('tears down address-keyed network resources', async () => {
    const populated = makeLedger({ network: 'net-1' });
    const resources = makeNetworkResources([
      { address: '10.0.0.0/24', externalId: 'res-a' },
      { address: '192.168.0.0/24', externalId: 'res-b' },
    ]);
    const service = build(netbird, makeState(), populated, resources);

    await service.teardownZone(ZONE.id);

    expect(netbird.deleteNetworkResource).toHaveBeenCalledWith('net-1', 'res-a');
    expect(netbird.deleteNetworkResource).toHaveBeenCalledWith('net-1', 'res-b');
    expect(resources.store.size).toBe(0);
  });

  it('keeps network-resource and router rows when the network row is already gone', async () => {
    const populated = makeLedger({ router: 'router-1' });
    const resources = makeNetworkResources([{ address: '10.0.0.0/24', externalId: 'res-a' }]);
    const service = build(netbird, makeState(), populated, resources);

    const result = await service.teardownZone(ZONE.id);

    expect(netbird.deleteNetworkResource).not.toHaveBeenCalled();
    expect(netbird.deleteRouter).not.toHaveBeenCalled();
    expect(result.deletedKinds).not.toContain('networkResource');
    expect(result.deletedKinds).not.toContain('router');
    expect(resources.store.has('10.0.0.0/24')).toBe(true);
    expect(populated.store.has('router')).toBe(true);
  });

  it('reconcileAll tears down a soft-deleted zone and fails soft per zone', async () => {
    const state = makeState({ zones: [ZONE, { ...ZONE, id: '22222222-2222-2222-2222-222222222222', name: 'zone-b' }] });
    const ledger = makeLedger();
    netbird.createGroup.mockRejectedValueOnce(new Error('boom'));
    const service = build(netbird, state, ledger);

    const results = await service.reconcileAll();

    expect(results).toHaveLength(1);
    expect(results[0]?.zoneId).toBe('22222222-2222-2222-2222-222222222222');
  });

  it('reconcileZoneForOrg asserts zone ownership before reconciling', async () => {
    const state = makeState();
    const service = build(netbird, state, makeLedger());

    await service.reconcileZoneForOrg(ZONE.id, ORG);

    expect(state.assertZoneOwnedBy).toHaveBeenCalledWith(ZONE.id, ORG);
    expect(netbird.createGroup).toHaveBeenCalled();
  });

  it('reconcileZoneForOrg rejects a foreign zone without touching NetBird', async () => {
    const state = makeState();
    state.assertZoneOwnedBy.mockRejectedValue(new NotFoundException('Zone not found'));
    const service = build(netbird, state, makeLedger());

    await expect(service.reconcileZoneForOrg(ZONE.id, ORG)).rejects.toThrow(NotFoundException);
    expect(state.getActiveZones).not.toHaveBeenCalled();
    expect(netbird.createGroup).not.toHaveBeenCalled();
  });

  it('listLedgerForOrg rejects a foreign zone before reading the ledger', async () => {
    const state = makeState();
    state.assertZoneOwnedBy.mockRejectedValue(new NotFoundException('Zone not found'));
    const ledger = makeLedger({ zoneGroup: 'g-zone' });
    const service = build(netbird, state, ledger);

    await expect(service.listLedgerForOrg(ZONE.id, ORG)).rejects.toThrow(NotFoundException);
    expect(ledger.listAll).not.toHaveBeenCalled();
  });
});
