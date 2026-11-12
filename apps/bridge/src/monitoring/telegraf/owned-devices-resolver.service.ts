import { Injectable } from '@nestjs/common';

import type { OwnedDevice } from './owned-device.types';
import { listOwnedDevices, type CachedTarget } from './owned-devices-resolver';
import type { SnmpProbe } from './snmp-probe';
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

export const APP_CLASS_NAME = 'owned-devices-resolver';

export interface OwnedDevicesResolverPorts {
  sensorDemotion?: SensorDemotionPort;
  snmpCreds?: SnmpCredentialsLookupPort;
  snmpProbe?: Pick<SnmpProbe, 'schedule'>;
}

@Injectable()
export class OwnedDevicesResolverService {
  private readonly warnedNoScrapeTarget = new Set<string>();
  private readonly targetCache = new Map<string, CachedTarget>();

  constructor(
    private readonly partitioner: BridgePartitionerPort,
    private readonly credsLookup: BmcCredentialsLookupPort,
    private readonly activeDevices: ActiveDevicesPort,
    private readonly infraTargets: InfraTargetsPort,
    private readonly pduClassifier: PduVendorClassifierPort,
    private readonly logger: TelegrafConfigWriterLogger,
    private readonly jobId: string = '',
    private readonly ports: OwnedDevicesResolverPorts = {},
  ) {}

  listOwned(timing: DiscoveryTiming): Promise<OwnedDevice[]> {
    return listOwnedDevices({
      partitioner: this.partitioner,
      credsLookup: this.credsLookup,
      activeDevices: this.activeDevices,
      infraTargets: this.infraTargets,
      pduClassifier: this.pduClassifier,
      ...this.ports,
      logger: this.logger,
      jobId: this.jobId,
      appClassName: APP_CLASS_NAME,
      warnedNoScrapeTarget: this.warnedNoScrapeTarget,
      targetCache: this.targetCache,
      timing,
    });
  }
}
