import { getPluginConfigToken } from '@hydrahost/plugin-sdk';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { getTelemetryMeter } from '@repo/telemetry';
import { getErrorMessage } from '@repo/utils';

import {
  type LedgerKind,
  type LedgerRow,
  type NetbirdGroup,
  type NetbirdNetwork,
  type NetbirdPolicyDetail,
  type NetbirdZoneAccessConfig,
  type ReconcileKind,
  type ReconcileResult,
} from '../schemas';
import { BrokkrStateReader, type PrefixRole } from './brokkr-state.reader';
import { NetbirdApiClient, type NetbirdPolicySpec } from './netbird-api.client';
import { LedgerRepository } from './netbird-ledger.repository';
import { networkResourceName, zoneObjectNames } from './netbird-names';
import {
  findSharedGroupId,
  findSharedGroupIds,
  ignoreMissing,
  policyMatchesSpec,
  refIds,
  sameIds,
} from './netbird-utils';
import { NetworkResourceRepository } from './network-resource.repository';

const NETBIRD_CONFIG_TOKEN = getPluginConfigToken('netbird-zone-access');

interface SharedGroups {
  bridges: string;
  support: string[];
  hosts: string;
  hydraAdmins: string;
}

interface ReconcileContext {
  sharedGroups: SharedGroups;
  groups: NetbirdGroup[];
  networks: NetbirdNetwork[];
  policies: NetbirdPolicyDetail[];
}

const TEARDOWN_ORDER: LedgerKind[] = [
  'bridgeSetupKey',
  'policyBridgeHosts',
  'policySupport',
  'policyHydraAdmins',
  'router',
  'network',
  'zoneGroup',
  'bridgeGroup',
  'hostsGroup',
];

@Injectable()
export class TopologyReconcilerService {
  private readonly logger = new Logger(TopologyReconcilerService.name);

  private readonly zonesReconciled = getTelemetryMeter('brokkr-hub').createCounter('brokkr.netbird.reconcile_zone', {
    description: 'NetBird zone reconcile passes, labelled by outcome',
  });

  constructor(
    private readonly netbird: NetbirdApiClient,
    private readonly state: BrokkrStateReader,
    private readonly ledger: LedgerRepository,
    private readonly networkResources: NetworkResourceRepository,
    @Inject(NETBIRD_CONFIG_TOKEN) private readonly config: NetbirdZoneAccessConfig,
  ) {}

  async reconcileZoneForOrg(zoneId: string, organizationId: string): Promise<ReconcileResult> {
    await this.state.assertZoneOwnedBy(zoneId, organizationId);
    return this.reconcileZone(zoneId);
  }

  async listLedgerForOrg(zoneId: string, organizationId: string): Promise<LedgerRow[]> {
    await this.state.assertZoneOwnedBy(zoneId, organizationId);
    return this.ledger.listAll(zoneId);
  }

  async reconcileZone(zoneId: string, context?: ReconcileContext): Promise<ReconcileResult> {
    const zone = await this.state.getZoneById(zoneId);
    if (!zone) return this.teardownZone(zoneId);

    const createdKinds: ReconcileKind[] = [];
    const updatedKinds: ReconcileKind[] = [];
    const deletedKinds: ReconcileKind[] = [];
    const ctx = context ?? (await this.buildContext());
    const resolvedGroups = ctx.sharedGroups;

    const names = zoneObjectNames(zone);
    const groupIds = { zoneGroup: '', bridgeGroup: '', hostsGroup: '' };

    for (const kind of ['zoneGroup', 'bridgeGroup', 'hostsGroup'] as const) {
      const existing = await this.ledger.get(zoneId, kind);
      if (existing) {
        groupIds[kind] = existing.externalId;
        const live = ctx.groups.find((g) => g.id === existing.externalId);
        if (live && live.name !== names[kind]) {
          await this.netbird.updateGroup(live, names[kind], refIds(live.peers));
          updatedKinds.push(kind);
        }
        continue;
      }
      const group = await this.netbird.createGroup(names[kind]);
      await this.ledger.upsert(zoneId, kind, group.id);
      groupIds[kind] = group.id;
      createdKinds.push(kind);
    }

    let networkId: string;
    const networkRow = await this.ledger.get(zoneId, 'network');
    if (networkRow) {
      networkId = networkRow.externalId;
      const live = ctx.networks.find((n) => n.id === networkId);
      if (live && live.name !== names.network) {
        await this.netbird.updateNetwork(networkId, names.network);
        updatedKinds.push('network');
      }
    } else {
      const network = await this.netbird.createNetwork(names.network);
      await this.ledger.upsert(zoneId, 'network', network.id);
      networkId = network.id;
      createdKinds.push('network');
    }

    if (!(await this.ledger.get(zoneId, 'router'))) {
      const router = await this.netbird.createRouter(networkId, groupIds.bridgeGroup);
      await this.ledger.upsert(zoneId, 'router', router.id);
      createdKinds.push('router');
    }

    const desiredPrefixes = [
      ...(await this.state.getZoneManagementPrefixes(zoneId)),
      ...(zone.networkType === 'VPC' ? await this.state.getZoneVpcSubnets(zoneId) : []),
    ];
    const accessGroups = (role: PrefixRole) => [
      role === 'COMMON' ? groupIds.zoneGroup : groupIds.hostsGroup,
      ...resolvedGroups.support,
    ];
    const desiredAddresses = new Set(desiredPrefixes.map((p) => p.cidr));
    const ledgeredResources = await this.networkResources.listByZone(zoneId);
    const existing = new Set(ledgeredResources.map((r) => r.address));
    const missingPrefixes = desiredPrefixes.filter((p) => !existing.has(p.cidr));
    if (missingPrefixes.length > 0) {
      for (const { cidr, role } of missingPrefixes) {
        const resource = await this.netbird.createNetworkResource(
          networkId,
          networkResourceName(zone, role),
          cidr,
          accessGroups(role),
        );
        await this.networkResources.upsert(zoneId, cidr, resource.id);
      }
      createdKinds.push('networkResource');
    }
    const roleByAddress = new Map(desiredPrefixes.map((p) => [p.cidr, p.role]));
    const keptResources = ledgeredResources.filter((r) => desiredAddresses.has(r.address));
    if (keptResources.length > 0) {
      const liveResources = await this.netbird.listNetworkResources(networkId);
      let regrouped = false;
      for (const row of keptResources) {
        const live = liveResources.find((r) => r.id === row.externalId);
        const role = roleByAddress.get(row.address);
        if (!live || !role) continue;
        const wanted = accessGroups(role);
        if (sameIds(live.groups, wanted)) continue;
        await this.netbird.updateNetworkResource(
          networkId,
          live.id,
          live.name ?? networkResourceName(zone, role),
          live.address,
          wanted,
        );
        regrouped = true;
      }
      if (regrouped) updatedKinds.push('networkResource');
    }
    const staleResources = ledgeredResources.filter((r) => !desiredAddresses.has(r.address));
    if (staleResources.length > 0) {
      for (const resource of staleResources) {
        await ignoreMissing(this.netbird.deleteNetworkResource(networkId, resource.externalId));
        await this.networkResources.delete(zoneId, resource.address);
      }
      deletedKinds.push('networkResource');
    }

    await this.ensurePolicy(zoneId, 'policyBridgeHosts', createdKinds, updatedKinds, ctx, {
      name: names.policyBridgeHosts,
      enabled: true,
      rules: [
        {
          name: 'bridge-hosts',
          enabled: true,
          action: 'accept',
          bidirectional: true,
          protocol: 'all',
          sources: [groupIds.bridgeGroup, resolvedGroups.bridges],
          destinations: [groupIds.hostsGroup, resolvedGroups.hosts],
        },
      ],
    });

    await this.ensurePolicy(zoneId, 'policySupport', createdKinds, updatedKinds, ctx, {
      name: names.policySupport,
      enabled: true,
      rules: [
        {
          name: 'support',
          enabled: true,
          action: 'accept',
          bidirectional: true,
          protocol: 'all',
          sources: [...resolvedGroups.support],
          destinations: [groupIds.bridgeGroup, groupIds.hostsGroup],
        },
      ],
    });

    if (zone.networkType === 'VPC') {
      await this.ensurePolicy(zoneId, 'policyHydraAdmins', createdKinds, updatedKinds, ctx, {
        name: names.policyHydraAdmins,
        enabled: true,
        rules: [
          {
            name: 'hydra-admins',
            enabled: true,
            action: 'accept',
            bidirectional: true,
            protocol: 'all',
            sources: [resolvedGroups.hydraAdmins],
            destinations: [groupIds.zoneGroup],
          },
        ],
      });
    } else {
      const staleHydraAdmins = await this.ledger.get(zoneId, 'policyHydraAdmins');
      if (staleHydraAdmins) {
        await ignoreMissing(this.netbird.deletePolicy(staleHydraAdmins.externalId));
        await this.ledger.delete(zoneId, 'policyHydraAdmins');
        deletedKinds.push('policyHydraAdmins');
      }
    }

    return { zoneId, createdKinds, updatedKinds, deletedKinds, tornDown: false };
  }

  async teardownZone(zoneId: string): Promise<ReconcileResult> {
    const deletedKinds: ReconcileKind[] = [];
    const networkId = (await this.ledger.get(zoneId, 'network'))?.externalId ?? null;

    for (const kind of TEARDOWN_ORDER) {
      if (kind === 'router' && (await this.teardownNetworkResources(zoneId, networkId))) {
        deletedKinds.push('networkResource');
      }
      const row = await this.ledger.get(zoneId, kind);
      if (!row) continue;
      try {
        await this.deleteObject(kind, row.externalId, networkId);
        await this.ledger.delete(zoneId, kind);
        deletedKinds.push(kind);
      } catch (error) {
        this.logger.warn(`Failed to tear down NetBird ${kind} for zone ${zoneId}: ${getErrorMessage(error)}`);
      }
    }

    return { zoneId, createdKinds: [], updatedKinds: [], deletedKinds, tornDown: true };
  }

  private async teardownNetworkResources(zoneId: string, networkId: string | null): Promise<boolean> {
    const resources = await this.networkResources.listByZone(zoneId);
    if (resources.length === 0) return false;
    if (!networkId) return false;
    for (const resource of resources) {
      try {
        await ignoreMissing(this.netbird.deleteNetworkResource(networkId, resource.externalId));
        await this.networkResources.delete(zoneId, resource.address);
      } catch (error) {
        this.logger.warn(
          `Failed to tear down NetBird network resource ${resource.address} for zone ${zoneId}: ${getErrorMessage(error)}`,
        );
      }
    }
    return true;
  }

  async reconcileAll(): Promise<ReconcileResult[]> {
    const results: ReconcileResult[] = [];
    const context = await this.buildContext();
    for (const zone of await this.state.getActiveZones()) {
      try {
        results.push(await this.reconcileZone(zone.id, context));
        this.zonesReconciled.add(1, { status: 'success' });
      } catch (error) {
        this.zonesReconciled.add(1, { status: 'failure' });
        this.logger.error(`Failed to reconcile zone ${zone.id}: ${getErrorMessage(error)}`);
      }
    }
    return results;
  }

  private async ensurePolicy(
    zoneId: string,
    kind: Extract<LedgerKind, 'policyBridgeHosts' | 'policySupport' | 'policyHydraAdmins'>,
    createdKinds: ReconcileKind[],
    updatedKinds: ReconcileKind[],
    ctx: ReconcileContext,
    spec: NetbirdPolicySpec,
  ): Promise<void> {
    const existing = await this.ledger.get(zoneId, kind);
    if (!existing) {
      const policy = await this.netbird.createPolicy(spec);
      await this.ledger.upsert(zoneId, kind, policy.id);
      createdKinds.push(kind);
      return;
    }
    const live = ctx.policies.find((p) => p.id === existing.externalId);
    if (live && !policyMatchesSpec(live, spec)) {
      await this.netbird.updatePolicy(existing.externalId, spec);
      updatedKinds.push(kind);
    }
  }

  private async buildContext(): Promise<ReconcileContext> {
    const [groups, networks, policies] = await Promise.all([
      this.netbird.listGroups(),
      this.netbird.listNetworks(),
      this.netbird.listPolicies(),
    ]);
    const support = findSharedGroupIds(groups, this.config.sharedGroupSupport);
    if (support.missing.length > 0) {
      this.logger.warn(`Shared NetBird support groups not found, skipped: ${support.missing.join(', ')}`);
    }
    return {
      sharedGroups: {
        bridges: findSharedGroupId(groups, this.config.sharedGroupBridges),
        support: support.ids,
        hosts: findSharedGroupId(groups, this.config.sharedGroupHosts),
        hydraAdmins: findSharedGroupId(groups, this.config.sharedGroupHydraAdmins),
      },
      groups,
      networks,
      policies,
    };
  }

  private async deleteObject(kind: LedgerKind, externalId: string, networkId: string | null): Promise<void> {
    switch (kind) {
      case 'bridgeSetupKey':
        await ignoreMissing(this.netbird.deleteSetupKey(externalId));
        return;
      case 'policyBridgeHosts':
      case 'policySupport':
      case 'policyHydraAdmins':
        await ignoreMissing(this.netbird.deletePolicy(externalId));
        return;
      case 'router':
        if (!networkId) throw new Error('Cannot delete router: network ledger entry is missing');
        await ignoreMissing(this.netbird.deleteRouter(networkId, externalId));
        return;
      case 'network':
        await ignoreMissing(this.netbird.deleteNetwork(externalId));
        return;
      case 'zoneGroup':
      case 'bridgeGroup':
      case 'hostsGroup':
        await ignoreMissing(this.netbird.deleteGroup(externalId));
        return;
      default: {
        const unhandled: never = kind;
        throw new Error(`deleteObject: unhandled LedgerKind '${String(unhandled)}'`);
      }
    }
  }
}
