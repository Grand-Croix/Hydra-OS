import type { LedgerKind, LedgerRow, NetworkResourceRow, PlanEntry } from '../schemas';
import type { ZctrlSetupKeyRepository } from './bridge-setup-key.repository';
import type { NetbirdApiClient, NetbirdPolicySpec } from './netbird-api.client';
import type { LedgerRepository } from './netbird-ledger.repository';
import type { NetworkResourceRepository } from './network-resource.repository';

export type ReconcileNetbird = Pick<
  NetbirdApiClient,
  | 'getGroup'
  | 'createGroup'
  | 'updateGroup'
  | 'deleteGroup'
  | 'createNetwork'
  | 'updateNetwork'
  | 'deleteNetwork'
  | 'createRouter'
  | 'updateRouter'
  | 'listRouters'
  | 'deleteRouter'
  | 'createNetworkResource'
  | 'listNetworkResources'
  | 'updateNetworkResource'
  | 'deleteNetworkResource'
  | 'createPolicy'
  | 'getPolicy'
  | 'updatePolicy'
  | 'deletePolicy'
  | 'deleteSetupKey'
>;
export type ReconcileLedger = Pick<LedgerRepository, 'get' | 'upsert' | 'delete'>;
export type ReconcileResources = Pick<NetworkResourceRepository, 'listByZone' | 'upsert' | 'delete'>;
export type ReconcileZctrlSetupKeys = Pick<ZctrlSetupKeyRepository, 'listByZone' | 'delete'>;

export interface ReconcileDeps {
  netbird: ReconcileNetbird;
  ledger: ReconcileLedger;
  networkResources: ReconcileResources;
  zctrlSetupKeys: ReconcileZctrlSetupKeys;
}

const PLAN_ID = 'plan:';

export type PlanIds = (target: PlanEntry['target']) => string;

function isPlanned(id: string): boolean {
  return id.startsWith(PLAN_ID);
}

export function planIds(): PlanIds {
  let counter = 0;
  return (target) => `${PLAN_ID}${target}:${++counter}`;
}

export function planDeps(live: ReconcileDeps, plan: PlanEntry[], planId: PlanIds = planIds()): ReconcileDeps {
  const record = (entry: PlanEntry) => {
    plan.push(entry);
  };
  const refs = (ids: string[]) => ids.map((id) => ({ id }));
  const savedPolicies = new Map<string, NetbirdPolicySpec>();

  const netbird: ReconcileNetbird = {
    getGroup: async (id) => (isPlanned(id) ? { id, name: '', peers: [], resources: [] } : live.netbird.getGroup(id)),
    createGroup: async (name) => {
      record({ op: 'create', target: 'group', name });
      return { id: planId('group'), name, peers: [], resources: [] };
    },
    updateGroup: async (group, name, peers) => {
      record({ op: 'update', target: 'group', name, id: isPlanned(group.id) ? undefined : group.id });
      return { id: group.id, name, peers: refs(peers), resources: group.resources ?? [] };
    },
    deleteGroup: async (id) => {
      record({ op: 'delete', target: 'group', id });
    },
    createNetwork: async (name) => {
      record({ op: 'create', target: 'network', name });
      return { id: planId('network'), name };
    },
    updateNetwork: async (id, name) => {
      record({ op: 'update', target: 'network', name, id });
      return { id, name };
    },
    deleteNetwork: async (id) => {
      record({ op: 'delete', target: 'network', id });
    },
    createRouter: async (networkId, peerGroupId) => {
      record({ op: 'create', target: 'router' });
      return { id: planId('router'), network_id: networkId, peer_groups: [peerGroupId] };
    },
    updateRouter: async (networkId, id, peerGroupId) => {
      record({ op: 'update', target: 'router', id });
      return { id, network_id: networkId, peer_groups: [peerGroupId] };
    },
    listRouters: async (networkId) => (isPlanned(networkId) ? [] : live.netbird.listRouters(networkId)),
    deleteRouter: async (_networkId, id) => {
      record({ op: 'delete', target: 'router', id });
    },
    createNetworkResource: async (_networkId, name, address, groups) => {
      record({ op: 'create', target: 'networkResource', name });
      return { id: planId('networkResource'), name, address, enabled: true, groups: refs(groups) };
    },
    listNetworkResources: async (networkId) =>
      isPlanned(networkId) ? [] : live.netbird.listNetworkResources(networkId),
    updateNetworkResource: async (_networkId, id, spec) => {
      record({ op: 'update', target: 'networkResource', name: spec.name, id });
      return { id, ...spec, groups: refs(spec.groups) };
    },
    deleteNetworkResource: async (_networkId, id) => {
      record({ op: 'delete', target: 'networkResource', id });
    },
    createPolicy: async (spec) => {
      record({ op: 'create', target: 'policy', name: spec.name });
      const id = planId('policy');
      savedPolicies.set(id, spec);
      return { id, name: spec.name, enabled: spec.enabled };
    },
    getPolicy: async (id) => {
      const saved = savedPolicies.get(id);
      return saved === undefined ? live.netbird.getPolicy(id) : { id, ...saved };
    },
    updatePolicy: async (id, spec) => {
      record({ op: 'update', target: 'policy', name: spec.name, id });
      savedPolicies.set(id, spec);
      return { id, name: spec.name, enabled: spec.enabled };
    },
    deletePolicy: async (id) => {
      record({ op: 'delete', target: 'policy', id });
    },
    deleteSetupKey: async (id) => {
      record({ op: 'delete', target: 'setupKey', id });
    },
  };

  const ledgerOverlay = new Map<string, LedgerRow | null>();
  const ledgerKey = (zoneId: string, kind: LedgerKind) => `${zoneId}/${kind}`;
  const ledger: ReconcileLedger = {
    get: async (zoneId, kind) => {
      const key = ledgerKey(zoneId, kind);
      const overlaid = ledgerOverlay.get(key);
      return overlaid !== undefined ? overlaid : live.ledger.get(zoneId, kind);
    },
    upsert: async (zoneId, kind, externalId) => {
      const now = new Date();
      const row: LedgerRow = {
        id: `${PLAN_ID}ledger:${kind}`,
        zoneId,
        kind,
        externalId,
        createdAt: now,
        updatedAt: now,
      };
      ledgerOverlay.set(ledgerKey(zoneId, kind), row);
      return row;
    },
    delete: async (zoneId, kind) => {
      ledgerOverlay.set(ledgerKey(zoneId, kind), null);
    },
  };

  const resourceOverlay = new Map<string, NetworkResourceRow | null>();
  const resourceKey = (zoneId: string, address: string) => `${zoneId}/${address}`;
  const networkResources: ReconcileResources = {
    listByZone: async (zoneId) => {
      const rows = (await live.networkResources.listByZone(zoneId)).filter(
        (row) => resourceOverlay.get(resourceKey(zoneId, row.address)) !== null,
      );
      for (const [key, row] of resourceOverlay) {
        if (row && key.startsWith(`${zoneId}/`) && !rows.some((r) => r.address === row.address)) rows.push(row);
      }
      return rows;
    },
    upsert: async (zoneId, address, externalId) => {
      resourceOverlay.set(resourceKey(zoneId, address), { zoneId, address, externalId });
    },
    delete: async (zoneId, address) => {
      resourceOverlay.set(resourceKey(zoneId, address), null);
    },
  };

  const deletedKeys = new Set<string>();
  const zctrlSetupKeys: ReconcileZctrlSetupKeys = {
    listByZone: async (zoneId) =>
      (await live.zctrlSetupKeys.listByZone(zoneId)).filter((row) => !deletedKeys.has(row.externalId)),
    delete: async (externalId) => {
      deletedKeys.add(externalId);
    },
  };

  return { netbird, ledger, networkResources, zctrlSetupKeys };
}
