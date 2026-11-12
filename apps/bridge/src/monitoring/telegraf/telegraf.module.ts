import { Module, type DynamicModule, type Provider } from '@nestjs/common';

import { ContextLogger, type LoggerLike } from '../../logger/logger.service';
import { SnmpClient } from '../../snmp/client';
import { getMonitoringTierTracker } from '../common/monitoring-tier';
import type { TelegrafManagerPublisherConfig } from '../monitoring.config';

import { OwnedDevicesResolverService } from './owned-devices-resolver.service';
import { SnmpProbe } from './snmp-probe';
import type {
  ActiveDevicesPort,
  BmcCredentialsLookupPort,
  BridgePartitionerPort,
  DeviceMonitoringStatePort,
  InfraTargetsPort,
  PduVendorClassifierPort,
  SensorDemotionPort,
  SnmpCredentialsLookupPort,
  TelegrafConfigWriterLogger,
  ZoneTelegrafConfigEventsPort,
  ZoneTelegrafConfigPort,
} from './telegraf-config-writer.types';
import { TelegrafManagerPublisherService } from './telegraf-manager-publisher.service';
import {
  TELEGRAF_CREDS_LOOKUP,
  TELEGRAF_PARTITIONER,
  TELEGRAF_PARTITIONER_INSTALLER,
  TELEGRAF_RUNTIME_CONFIG,
  TELEGRAF_RUNTIME_JOB_ID,
  TELEGRAF_RUNTIME_LOGGER,
  TelegrafRuntimeService,
  type TelegrafBmcCredentialsLookupLike,
  type TelegrafPartitionerInstaller,
  type TelegrafPartitionerLike,
  type TelegrafRuntimeConfig,
} from './telegraf-runtime.service';

export const TELEGRAF_BRIDGE_PARTITIONER = Symbol('TELEGRAF_BRIDGE_PARTITIONER');
export const TELEGRAF_BMC_CREDENTIALS_LOOKUP = Symbol('TELEGRAF_BMC_CREDENTIALS_LOOKUP');
export const TELEGRAF_ACTIVE_DEVICES = Symbol('TELEGRAF_ACTIVE_DEVICES');
export const TELEGRAF_INFRA_TARGETS = Symbol('TELEGRAF_INFRA_TARGETS');
export const TELEGRAF_PDU_CLASSIFIER = Symbol('TELEGRAF_PDU_CLASSIFIER');
export const TELEGRAF_WRITER_LOGGER = Symbol('TELEGRAF_WRITER_LOGGER');
export const TELEGRAF_WRITER_JOB_ID = Symbol('TELEGRAF_WRITER_JOB_ID');
export const TELEGRAF_SENSOR_DEMOTION = Symbol('TELEGRAF_SENSOR_DEMOTION');

export interface TelegrafModuleOptions {
  partitioner: BridgePartitionerPort & TelegrafPartitionerLike;
  credsLookup: BmcCredentialsLookupPort & TelegrafBmcCredentialsLookupLike;
  activeDevices: ActiveDevicesPort;
  infraTargets: InfraTargetsPort;
  pduClassifier: PduVendorClassifierPort;
  sensorDemotion?: SensorDemotionPort;
  zoneConfig?: ZoneTelegrafConfigPort;
  zoneConfigEvents?: ZoneTelegrafConfigEventsPort;
  deviceStates?: DeviceMonitoringStatePort;
  snmpCreds?: SnmpCredentialsLookupPort;
  // the shared v2c community telegraf also reads from PDU_SNMP_COMMUNITY; null skips v2c probes
  pduSnmpCommunity?: string | null;
  runtimeConfig: TelegrafRuntimeConfig;
  publisherConfig: TelegrafManagerPublisherConfig;
  writerLogger?: TelegrafConfigWriterLogger;
  runtimeLogger?: LoggerLike;
  jobId?: string;
  installPartitioner?: TelegrafPartitionerInstaller;
}

@Module({})
export class TelegrafModule {
  static forRoot(options: TelegrafModuleOptions): DynamicModule {
    const providers: Provider[] = [
      { provide: TELEGRAF_BRIDGE_PARTITIONER, useValue: options.partitioner },
      { provide: TELEGRAF_BMC_CREDENTIALS_LOOKUP, useValue: options.credsLookup },
      { provide: TELEGRAF_ACTIVE_DEVICES, useValue: options.activeDevices },
      { provide: TELEGRAF_INFRA_TARGETS, useValue: options.infraTargets },
      { provide: TELEGRAF_PDU_CLASSIFIER, useValue: options.pduClassifier },
      { provide: TELEGRAF_SENSOR_DEMOTION, useValue: options.sensorDemotion ?? null },
      {
        provide: TELEGRAF_WRITER_LOGGER,
        useFactory: (defaultLogger: ContextLogger) => options.writerLogger ?? defaultLogger,
        inject: [ContextLogger],
      },
      { provide: TELEGRAF_WRITER_JOB_ID, useValue: options.jobId ?? '' },
      { provide: TELEGRAF_PARTITIONER, useValue: options.partitioner },
      { provide: TELEGRAF_CREDS_LOOKUP, useValue: options.credsLookup },
      { provide: TELEGRAF_RUNTIME_CONFIG, useValue: options.runtimeConfig },
      { provide: TELEGRAF_RUNTIME_JOB_ID, useValue: options.jobId ?? '' },
      { provide: TELEGRAF_RUNTIME_LOGGER, useValue: options.runtimeLogger ?? null },
      {
        provide: TELEGRAF_PARTITIONER_INSTALLER,
        useValue: options.installPartitioner ?? null,
      },
      {
        provide: OwnedDevicesResolverService,
        useFactory: (
          partitioner: BridgePartitionerPort,
          credsLookup: BmcCredentialsLookupPort,
          activeDevices: ActiveDevicesPort,
          infraTargets: InfraTargetsPort,
          pduClassifier: PduVendorClassifierPort,
          logger: TelegrafConfigWriterLogger,
          jobId: string,
          sensorDemotion: SensorDemotionPort | null,
        ): OwnedDevicesResolverService =>
          new OwnedDevicesResolverService(
            partitioner,
            credsLookup,
            activeDevices,
            infraTargets,
            pduClassifier,
            logger,
            jobId,
            {
              sensorDemotion: sensorDemotion ?? undefined,
              snmpCreds: options.snmpCreds,
              snmpProbe:
                options.snmpCreds === undefined
                  ? undefined
                  : new SnmpProbe(
                      new SnmpClient(jobId),
                      options.pduSnmpCommunity ?? null,
                      getMonitoringTierTracker(),
                      logger,
                      jobId,
                    ),
            },
          ),
        inject: [
          TELEGRAF_BRIDGE_PARTITIONER,
          TELEGRAF_BMC_CREDENTIALS_LOOKUP,
          TELEGRAF_ACTIVE_DEVICES,
          TELEGRAF_INFRA_TARGETS,
          TELEGRAF_PDU_CLASSIFIER,
          TELEGRAF_WRITER_LOGGER,
          TELEGRAF_WRITER_JOB_ID,
          TELEGRAF_SENSOR_DEMOTION,
        ],
      },
      {
        provide: TelegrafManagerPublisherService,
        useFactory: (
          resolver: OwnedDevicesResolverService,
          logger: TelegrafConfigWriterLogger,
          jobId: string,
        ): TelegrafManagerPublisherService =>
          new TelegrafManagerPublisherService(resolver, options.publisherConfig, logger, jobId, {
            zoneConfig: options.zoneConfig,
            zoneConfigEvents: options.zoneConfigEvents,
            deviceStates: options.deviceStates,
          }),
        inject: [OwnedDevicesResolverService, TELEGRAF_WRITER_LOGGER, TELEGRAF_WRITER_JOB_ID],
      },
      TelegrafRuntimeService,
    ];

    return {
      module: TelegrafModule,
      providers,
      exports: [TelegrafRuntimeService, OwnedDevicesResolverService],
    };
  }
}

export type {
  ActiveDevicesPort,
  BmcCredentialsLookupPort,
  BridgePartitionerPort,
  InfraTargetsPort,
  PduVendorClassifierPort,
  TelegrafBmcCredentialsLookupLike,
  TelegrafConfigWriterLogger,
  TelegrafPartitionerInstaller,
  TelegrafPartitionerLike,
  TelegrafRuntimeConfig,
};

export {
  TELEGRAF_CREDS_LOOKUP,
  TELEGRAF_PARTITIONER,
  TELEGRAF_PARTITIONER_INSTALLER,
  TELEGRAF_RUNTIME_CONFIG,
  TELEGRAF_RUNTIME_JOB_ID,
  TELEGRAF_RUNTIME_LOGGER,
};
