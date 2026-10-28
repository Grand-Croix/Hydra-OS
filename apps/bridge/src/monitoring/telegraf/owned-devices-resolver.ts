import { KIND_SWITCH } from '@repo/monitoring-common';

import { ADDRESS_FAMILIES, ADDRESS_FAMILY_IPMI, extractAddress, extractBmcIp } from '../common/active-devices.service';
import { getMonitoringTierTracker, moreSevereTier } from '../common/monitoring-tier';

import type { OwnedDevice } from './owned-device.types';
import { KIND_PDU, KIND_SERVER } from './owned-device.types';
import type {
  ActiveDevicesPort,
  BmcCredentialsLookupPort,
  BridgePartitionerPort,
  InfraTargetsPort,
  PduVendorClassifierPort,
  SensorDemotionPort,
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
}

export interface ResolveTargetDeps {
  readonly credsLookup: BmcCredentialsLookupPort;
  readonly activeDevices: ActiveDevicesPort;
  readonly infraTargets: InfraTargetsPort;
  readonly pduClassifier: PduVendorClassifierPort;
  // Absent = never demoted (mechanism inert until a demotion source is wired). (hydra-zlt.8)
  readonly sensorDemotion?: SensorDemotionPort;
  readonly logger: TelegrafConfigWriterLogger;
  readonly jobId: string;
  readonly appClassName: string;
  // Warn-once memory for devices with no scrape target; shared with the caller so a device isn't
  // re-warned every tick. The caller owns pruning of departed devices.
  readonly warnedNoScrapeTarget: Set<string>;
}

export interface ListOwnedDevicesDeps extends ResolveTargetDeps {
  readonly partitioner: BridgePartitionerPort;
}

// Servers require sealed BMC creds; PDU/CDU need only the mgmt-only IP (SNMP community from telegraf
// env, CDU creds resolved on demand). Null = no scrape target yet; caller retries next tick.
export async function resolveOwnedTarget(deviceId: string, deps: ResolveTargetDeps): Promise<ResolvedTarget | null> {
  const data = await deps.activeDevices.getCachedDeviceData(deviceId, deps.jobId);
  const kind = deps.infraTargets.classifyRole(deps.infraTargets.extractRole(data));

  if (kind === KIND_SWITCH) return null;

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

  if (kind !== KIND_PDU) {
    return { kind, bmcIp, pduProfile: null, icmpFamilies, icmpAddresses: icmpAddressesFor(bmcIp), sensorsDisabled };
  }
  const pduProfile = deps.pduClassifier.classifyPduVendor(data);
  if (pduProfile === null) {
    await deps.logger.warning(
      `PDU device ${deviceId}: unrecognized vendor (no SNMP profile); only ICMP will be collected`,
      { appClassName: deps.appClassName, jobId: deps.jobId },
    );
  }
  return { kind, bmcIp, pduProfile, icmpFamilies, icmpAddresses: icmpAddressesFor(bmcIp), sensorsDisabled };
}

export async function listOwnedDevices(deps: ListOwnedDevicesDeps): Promise<OwnedDevice[]> {
  const currentIds = new Set<string>();
  for await (const deviceId of deps.activeDevices.iterActiveDeviceIds(deps.jobId)) {
    currentIds.add(deviceId);
  }
  for (const gone of [...deps.warnedNoScrapeTarget]) {
    if (!currentIds.has(gone)) deps.warnedNoScrapeTarget.delete(gone);
  }

  const now = Date.now();
  const tracker = getMonitoringTierTracker();
  const owned: OwnedDevice[] = [];
  for (const deviceId of currentIds) {
    if (!deps.partitioner.owns(deviceId)) continue;
    const target = await resolveOwnedTarget(deviceId, deps);
    if (target === null) continue;
    // Live OOB-outcome tier, floored by the device-health demotion so a known-bad BMC starts throttled.
    const tier = moreSevereTier(tracker.tierOf(deviceId, now), target.sensorsDisabled ? 'unauthorized' : 'full');
    owned.push({
      device_id: deviceId,
      kind: target.kind,
      pdu_profile: target.pduProfile,
      bmc_ip: target.bmcIp,
      address_families: target.icmpFamilies,
      icmp_addresses: target.icmpAddresses,
      monitoring_tier: tier,
      sensors_disabled: tier === 'unauthorized' || tier === 'suspended',
    });
  }
  return owned;
}
