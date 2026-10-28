import { Injectable } from '@nestjs/common';

import type { OwnedDevice } from './owned-device.types';
import { listOwnedDevices } from './owned-devices-resolver';
import type {
  ActiveDevicesPort,
  BmcCredentialsLookupPort,
  BridgePartitionerPort,
  InfraTargetsPort,
  PduVendorClassifierPort,
  SensorDemotionPort,
  TelegrafConfigWriterLogger,
} from './telegraf-config-writer.types';

export const APP_CLASS_NAME = 'owned-devices-resolver';

@Injectable()
export class OwnedDevicesResolverService {
  private readonly warnedNoScrapeTarget = new Set<string>();

  constructor(
    private readonly partitioner: BridgePartitionerPort,
    private readonly credsLookup: BmcCredentialsLookupPort,
    private readonly activeDevices: ActiveDevicesPort,
    private readonly infraTargets: InfraTargetsPort,
    private readonly pduClassifier: PduVendorClassifierPort,
    private readonly logger: TelegrafConfigWriterLogger,
    private readonly jobId: string = '',
    private readonly sensorDemotion?: SensorDemotionPort,
  ) {}

  listOwned(): Promise<OwnedDevice[]> {
    return listOwnedDevices({
      partitioner: this.partitioner,
      credsLookup: this.credsLookup,
      activeDevices: this.activeDevices,
      infraTargets: this.infraTargets,
      pduClassifier: this.pduClassifier,
      sensorDemotion: this.sensorDemotion,
      logger: this.logger,
      jobId: this.jobId,
      appClassName: APP_CLASS_NAME,
      warnedNoScrapeTarget: this.warnedNoScrapeTarget,
    });
  }
}
