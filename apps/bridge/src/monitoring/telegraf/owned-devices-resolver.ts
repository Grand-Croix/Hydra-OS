import { KIND_SWITCH, type DeviceSnmpCredentials, type SwitchNos } from '@repo/monitoring-common';

import { ADDRESS_FAMILIES, ADDRESS_FAMILY_IPMI, extractAddress, extractBmcIp } from '../common/active-devices.service';
import { getMonitoringTierTracker, moreSevereTier } from '../common/monitoring-tier';

import { getErrorMessage } from '../../common/error-utils';
import type { OwnedDevice } from './owned-device.types';
import { KIND_PDU, KIND_SERVER } from './owned-device.types';
import type { SnmpProbe, SnmpProbeTarget } from './snmp-probe';
import { classifySwitchNos } from './switch-nos';
import type {
  ActiveDevicesPort,
  BmcCredentialsLookupPort,
  BridgePartitionerPort,
  DiscoveryTiming,
  InfraTargetsPort,
  PduVendorClassifierPort,
  SensorDemotionPort,
  SnmpCredentialsLookupPort,
  TelegrafConfigWriterLogger,
} from './telegraf-config-writer.types';

export interface ResolvedTarget {
  readonly kind: string;
  readonly bmcIp: string;
  readonly pduProfile: string | null;
  readonly icmpFamilies: readonly string[];
  // family -> IP, resolved the same way the bridge /ping endpoint does, for native telegraf ping.
  readonly icmpAddresses: Record<string, string>;
  readonly sensorsDisabled: boolean;
  readonly snmp: DeviceSnmpCredentials | null;
  readonly switchNos: SwitchNos | null;
  readonly internalName: string | null;
}

export interface ResolveTargetDeps {
  readonly credsLookup: BmcCredentialsLookupPort;
  readonly activeDevices: ActiveDevicesPort;
  readonly infraTargets: InfraTargetsPort;
  readonly pduClassifier: PduVendorClassifierPort;
  // Absent = never demoted (mechanism inert until a demotion source is wired).
  readonly sensorDemotion?: SensorDemotionPort;
  readonly snmpCreds?: SnmpCredentialsLookupPort;
  readonly logger: TelegrafConfigWriterLogger;
  readonly jobId: string;
  readonly appClassName: string;
  // Warn-once memory for devices with no scrape target; shared with the caller so a device isn't
  // re-warned every tick. The caller owns pruning of departed devices.
  readonly warnedNoScrapeTarget: Set<string>;
}

export interface CachedTarget {
  readonly target: ResolvedTarget | null;
  readonly resolvedAt: number;
}

export interface ListOwnedDevicesDeps extends ResolveTargetDeps {
  readonly partitioner: BridgePartitionerPort;
  // Resolved device facts by device id, reused across publisher ticks; the caller owns the map.
  readonly targetCache?: Map<string, CachedTarget>;
  readonly snmpProbe?: Pick<SnmpProbe, 'schedule'>;
  readonly timing: DiscoveryTiming;
}

// Servers require sealed BMC creds; PDU/CDU/switch need only the mgmt-only IP (SNMP credentials from the
// device's SNMP secret, CDU creds resolved on demand). Null = no scrape target yet; caller retries next tick.
export async function resolveOwnedTarget(deviceId: string, deps: ResolveTargetDeps): Promise<ResolvedTarget | null> {
  const data = await deps.activeDevices.getCachedDeviceTelemetry(deviceId, deps.jobId);
  const kind = deps.infraTargets.classifyRole(deps.infraTargets.extractRole(data));
  // routers share the switch slug but have no snmp profile, and their mgmt address is not a switch's
  if (data?.device_role === 'Router') return null;

  const icmpFamilies = ADDRESS_FAMILIES.filter(
    (family) => family === ADDRESS_FAMILY_IPMI || (data !== null && extractAddress(data, family) !== null),
  );
  const icmpAddressesFor = (bmcIp: string): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const family of icmpFamilies) {
      const ip = family === ADDRESS_FAMILY_IPMI ? bmcIp : extractAddress(data, family);
      if (ip !== null) out[family] = ip;
    }
    return out;
  };
  const sensorsDisabled = deps.sensorDemotion ? await deps.sensorDemotion.isDemoted(deviceId) : false;
  const internalName =
    typeof data?.internal_name === 'string' && data.internal_name.trim() !== '' ? data.internal_name.trim() : null;

  if (kind === KIND_SERVER) {
    const creds = await deps.credsLookup.get(deviceId);
    if (creds === null) return null;
    return {
      kind,
      bmcIp: creds.bmcIp,
      pduProfile: null,
      icmpFamilies,
      icmpAddresses: icmpAddressesFor(creds.bmcIp),
      sensorsDisabled,
      snmp: null,
      switchNos: null,
      internalName,
    };
  }

  const bmcIp = data === null ? null : extractBmcIp(data);
  if (bmcIp === null) {
    if (!deps.warnedNoScrapeTarget.has(deviceId)) {
      deps.warnedNoScrapeTarget.add(deviceId);
      await deps.logger.warning(`${kind} device ${deviceId}: no mgmt-only IP in device data; skipping`, {
        appClassName: deps.appClassName,
        jobId: deps.jobId,
      });
    }
    return null;
  }
  deps.warnedNoScrapeTarget.delete(deviceId);

  let snmp: DeviceSnmpCredentials | null = null;
  if ((kind === KIND_SWITCH || kind === KIND_PDU) && deps.snmpCreds) {
    try {
      snmp = await deps.snmpCreds.get(deviceId);
    } catch (error) {
      // left unresolved, so the device is retried within a minute instead of cached as having no credentials
      await deps.logger.warning(`snmp secret lookup failed for ${deviceId}: ${getErrorMessage(error)}`, {
        appClassName: deps.appClassName,
        jobId: deps.jobId,
      });
      return null;
    }
  }

  if (kind === KIND_SWITCH) {
    return {
      kind,
      bmcIp,
      pduProfile: null,
      icmpFamilies,
      icmpAddresses: icmpAddressesFor(bmcIp),
      sensorsDisabled,
      snmp,
      switchNos: classifySwitchNos(data),
      internalName,
    };
  }

  if (kind !== KIND_PDU) {
    return {
      kind,
      bmcIp,
      pduProfile: null,
      icmpFamilies,
      icmpAddresses: icmpAddressesFor(bmcIp),
      sensorsDisabled,
      snmp: null,
      switchNos: null,
      internalName,
    };
  }
  const pduProfile = deps.pduClassifier.classifyPduVendor(data);
  if (pduProfile === null) {
    await deps.logger.warning(
      `PDU device ${deviceId}: unrecognized vendor (no SNMP profile); only ICMP will be collected`,
      { appClassName: deps.appClassName, jobId: deps.jobId },
    );
  }
  return {
    kind,
    bmcIp,
    pduProfile,
    icmpFamilies,
    icmpAddresses: icmpAddressesFor(bmcIp),
    sensorsDisabled,
    snmp,
    switchNos: null,
    internalName,
  };
}

export async function listOwnedDevices(deps: ListOwnedDevicesDeps): Promise<OwnedDevice[]> {
  const currentIds = new Set<string>();
  for await (const deviceId of deps.activeDevices.iterActiveDeviceIds(deps.jobId, deps.timing.activeDeviceRescanMs)) {
    currentIds.add(deviceId);
  }
  for (const gone of [...deps.warnedNoScrapeTarget]) {
    if (!currentIds.has(gone)) deps.warnedNoScrapeTarget.delete(gone);
  }
  for (const gone of [...(deps.targetCache?.keys() ?? [])]) {
    if (!currentIds.has(gone)) deps.targetCache?.delete(gone);
  }

  const now = Date.now();
  const tracker = getMonitoringTierTracker();
  const owned: OwnedDevice[] = [];
  const snmpTargets: SnmpProbeTarget[] = [];
  for (const deviceId of currentIds) {
    if (!deps.partitioner.owns(deviceId)) continue;
    // facts (role, addresses, creds, health demotion) change rarely; only the in-memory tier is live
    const cached = deps.targetCache?.get(deviceId);
    // a device with no target yet (creds or neighbour entry missing) is retried sooner
    const maxAge = cached?.target === null ? deps.timing.unresolvedRetryMs : deps.timing.targetRefreshMs;
    let target: ResolvedTarget | null;
    if (cached !== undefined && now - cached.resolvedAt < maxAge) {
      target = cached.target;
    } else {
      target = await resolveOwnedTarget(deviceId, deps);
      deps.targetCache?.set(deviceId, { target, resolvedAt: now });
    }
    if (target === null) continue;
    if (target.kind === KIND_PDU || target.kind === KIND_SWITCH) {
      snmpTargets.push({ deviceId, ip: target.bmcIp, snmp: target.snmp, sharedCommunity: target.kind === KIND_PDU });
    }
    // Live OOB-outcome tier, floored by the device-health demotion so a known-bad BMC starts throttled.
    // Left unset until either is known, so the hub shows no state rather than a guessed `ok`.
    const tier =
      tracker.has(deviceId) || target.sensorsDisabled
        ? moreSevereTier(
            tracker.tierOf(deviceId, now, deps.timing.halfOpenCooldownMs),
            target.sensorsDisabled ? 'unauthorized' : 'full',
          )
        : undefined;
    owned.push({
      device_id: deviceId,
      kind: target.kind,
      pdu_profile: target.pduProfile,
      bmc_ip: target.bmcIp,
      address_families: target.icmpFamilies,
      icmp_addresses: target.icmpAddresses,
      monitoring_tier: tier,
      sensors_disabled: tier === 'unauthorized' || tier === 'suspended',
      internal_name: target.internalName,
      ...(target.kind === KIND_PDU || target.kind === KIND_SWITCH
        ? {
            snmp_v3:
              target.snmp?.version === '3'
                ? {
                    user: target.snmp.v3.user,
                    auth_protocol: target.snmp.v3.authProtocol,
                    priv_protocol: target.snmp.v3.privProtocol ?? null,
                  }
                : null,
            snmp_community: target.snmp?.version === '2c' ? target.snmp.community : null,
          }
        : {}),
      ...(target.kind === KIND_SWITCH ? { switch_nos: target.switchNos } : {}),
    });
  }
  if (deps.timing.snmpProbeMs !== null) deps.snmpProbe?.schedule(snmpTargets, now, deps.timing.snmpProbeMs);
  return owned;
}
