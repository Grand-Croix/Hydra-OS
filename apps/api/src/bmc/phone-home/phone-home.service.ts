import { PLUGIN_EVENT_BUS, type PluginEventBus } from '@hydrahost/plugin-sdk';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CreateDeviceDiagnosticsRequest } from '@repo/api-client';
import { DeviceTokenContext, ServerLifecycleStatus, ServerPowerStatus } from '@repo/database';
import { serverLifecycleToSlug, statusSlugToServerLifecycle } from '@repo/device-domain';
import { DeviceTelemetrySync } from '@repo/lifecycle';
import { getTelemetryMeter } from '@repo/telemetry';
import { isRecord } from '@repo/utils';
import { ContextService } from 'src/common/context/context.service';
import { Logger } from 'src/common/decorators/logger.decorator';
import { getErrorMessage } from 'src/common/error-utils';
import { DeviceTokensService } from 'src/device-tokens/device-tokens.service';
import { withPowerChangeSource } from 'src/devices/device-status-effects/power-change-source';
import { readEventDevice } from 'src/events/event-device';
import { LifecycleInboundService } from 'src/lifecycle/inbound/lifecycle-inbound.service';
import { LoggerService } from 'src/logger/logger.service';
import { createDeviceLifecycleTransitionsCounter } from 'src/telemetry/domain-metrics';
import { DeviceRecordPublisher } from 'src/zctrl/device-record/device-record-publisher.service';
import { JobLogWriterService } from 'src/zctrl/job-logs/job-log-writer.service';
import { ZctrlInventoryCollectionService } from 'src/zctrl/lifecycle/inventory-collection.service';
import { QualifyOrchestrationService } from 'src/zctrl/lifecycle/qualify-orchestration.service';
import { PhoneHomeRepository } from './phone-home.repository';
import type { DeviceAggregate } from './phone-home.types';

@Injectable()
export class PhoneHomeService {
  // No-op meters when telemetry/metrics are off. Labels are low-cardinality by
  // construction: token-context and lifecycle-status enums.
  private readonly phoneHomesProcessed = getTelemetryMeter('brokkr-hub').createCounter('brokkr.phone_home.processed', {
    description: 'Phone-home callbacks processed, by token context and resulting status',
  });
  private readonly lifecycleTransitions = createDeviceLifecycleTransitionsCounter();
  private readonly hydraHostEnv: string;

  constructor(
    @Logger(PhoneHomeService.name) private readonly logger: LoggerService,
    private readonly phoneHomeRepository: PhoneHomeRepository,
    private readonly qualifyOrchestration: QualifyOrchestrationService,
    private readonly zctrlInventoryCollection: ZctrlInventoryCollectionService,
    private readonly lifecycleInbound: LifecycleInboundService,
    private readonly contextService: ContextService,
    private readonly jobLogWriter: JobLogWriterService,
    private readonly configService: ConfigService,
    private readonly deviceTokensService: DeviceTokensService,
    private readonly deviceRecordPublisher: DeviceRecordPublisher,
    @Inject(PLUGIN_EVENT_BUS)
    private readonly eventBus: PluginEventBus,
    private readonly deviceTelemetrySync: DeviceTelemetrySync,
  ) {
    // HH_ENV is unset on self-hosted BOSS; non-'prod' skips managed failure-class emissions.
    this.hydraHostEnv = this.configService.get<string>('HH_ENV') ?? 'local';
    // Pre-register the alerted-on series at zero: increase()/rate() can't see a series' birth, so
    // without this the first FAILED transition after a hub restart never fires the saga-failures alert.
    this.lifecycleTransitions.add(0, { to_status: ServerLifecycleStatus.FAILED, source: 'phone_home' });
  }

  async createDeviceDiagnostics(deviceId: string, data: CreateDeviceDiagnosticsRequest) {
    const device = await this.phoneHomeRepository.getDeviceByUuid(deviceId);
    if (!device) {
      throw new NotFoundException(`Device with ID ${deviceId} not found`);
    }

    const created = await this.phoneHomeRepository.createDeviceDiagnostics(deviceId, data);

    await this.emitDiagnosticsFailed(deviceId, device.name, created.id, created.deploymentId, data);

    return created;
  }

  private async emitDiagnosticsFailed(
    deviceId: string,
    deviceName: string,
    diagnosticsId: string,
    deploymentId: string,
    data: CreateDeviceDiagnosticsRequest,
  ): Promise<void> {
    if (this.hydraHostEnv !== 'prod') {
      return;
    }

    const payload = data.data;
    if (!isRecord(payload) || !Array.isArray(payload.errors) || payload.errors.length === 0) {
      return;
    }

    try {
      const deployment = await this.phoneHomeRepository.getDeploymentFailureContext(deploymentId);
      if (!deployment) {
        return;
      }

      const errors = payload.errors
        .slice(0, 5)
        .map((error) => (typeof error === 'string' ? error : JSON.stringify(error)).slice(0, 200));

      this.eventBus.emit('device.diagnostics.failed', {
        deviceId,
        deviceName,
        episodeKey: diagnosticsId,
        type: data.type,
        errors,
        deployment: {
          id: deployment.id,
          customerOrganizationId: deployment.customerId,
          operatingSystemName: deployment.baseLayer?.name ?? null,
          deployer: {
            email: deployment.deployer.email,
            firstName: deployment.deployer.firstName,
            lastName: deployment.deployer.lastName,
          },
        },
        device: await readEventDevice(deviceId),
      });

      this.logger.log(`Emitted device.diagnostics.failed for device ${deviceId} (${errors.length} errors)`);
    } catch (error) {
      this.logger.error(`Failed to emit device.diagnostics.failed for device ${deviceId}`, getErrorMessage(error));
    }
  }

  async execute(deviceId: string, tokenContext?: DeviceTokenContext) {
    this.logger.log(`Processing phone home for device ${deviceId}`);

    const device = await this.phoneHomeRepository.getDeviceByUuid(deviceId);
    if (!device) {
      throw new NotFoundException('Device not found');
    }

    const identity = this.contextService.deviceIdentity ?? null;
    const effectiveContext = tokenContext ?? identity?.context ?? null;
    // An explicit tokenContext is the legacy no-token path, so no phoning token can be superseded.
    const phoningTokenId = tokenContext ? null : (identity?.tokenId ?? null);

    const updatedDeviceStatus = await this.parseDeviceStatusUpdate(device, effectiveContext, phoningTokenId);
    // Phone-home proves the device is running regardless of zone-controller-reported power. The conditional write
    // reports whether the status actually changed, so concurrent/same-status re-phones don't double-count.
    const { transitioned } = await withPowerChangeSource('phone_home', () =>
      this.phoneHomeRepository.updateDevice(device.id, updatedDeviceStatus, ServerPowerStatus.On),
    );
    this.deviceTelemetrySync.markDirty([device.id]);
    if (device.zoneId) await this.deviceRecordPublisher.republishBestEffort(this.logger, device.id, 'phone-home');

    // Slug→enum conversion cannot throw here: updateDevice already applied it.
    const writtenLifecycleStatus = statusSlugToServerLifecycle(updatedDeviceStatus);
    if (transitioned) {
      this.lifecycleTransitions.add(1, { to_status: writtenLifecycleStatus, source: 'phone_home' });
    }
    this.phoneHomesProcessed.add(1, {
      token_context: effectiveContext ?? 'unknown',
      resulting_status: updatedDeviceStatus,
    });

    const zoneId = device.zoneId;
    if (zoneId) {
      try {
        const planId = await this.phoneHomeRepository.findActivePlanIdForDevice(device.id);
        if (planId) {
          await this.jobLogWriter.write(
            zoneId,
            planId,
            'info',
            `Phone-home from device ${device.id}: lifecycle status ${updatedDeviceStatus} (token context ${this.contextService.deviceIdentity?.context ?? 'unknown'})`,
            'PhoneHomeService',
          );
        }
      } catch (error) {
        this.logger.warn(`Failed to write phone-home job log for device ${device.id}: ${getErrorMessage(error)}`);
      }
    }

    if (updatedDeviceStatus === 'provisioned') {
      await this.qualifyOrchestration.handleDeviceProvisioned(device.id);
      await this.lifecycleInbound.applyPhoneHome(device.id);
    }

    await this.maybeEnqueueDiscovery(device, updatedDeviceStatus);

    return { deviceId };
  }

  private async maybeEnqueueDiscovery(device: DeviceAggregate, updatedStatus: string) {
    if (updatedStatus !== 'inventory') {
      return;
    }

    const zoneId = device.zoneId;
    if (!zoneId) {
      this.logger.warn(`Cannot enqueue discovery for device ${device.id}: no zoneId assigned`);
      return;
    }

    try {
      await this.zctrlInventoryCollection.startInventoryCollection(device.id, zoneId, 'phone-home');
      this.logger.log(`Phone-home triggered discovery for device ${device.id} (inventory)`);
    } catch (error) {
      this.logger.warn(`Failed to enqueue phone-home discovery for device ${device.id}: ${getErrorMessage(error)}`);
    }
  }

  private async parseDeviceStatusUpdate(
    device: DeviceAggregate,
    tokenContext: DeviceTokenContext | null,
    phoningTokenId: string | null,
  ) {
    const lifecycle = device.server?.lifecycleStatus ?? null;
    switch (lifecycle) {
      case ServerLifecycleStatus.PROVISIONING:
        if (
          tokenContext === DeviceTokenContext.BROKKR_LIVE ||
          (await this.isSupersededDeploymentOsToken(device.id, phoningTokenId))
        ) {
          return 'provisioning';
        }
        return 'provisioned';
      case ServerLifecycleStatus.OFFLINE: {
        const hasActiveDeployment = await this.phoneHomeRepository.hasActiveDeployment(device.id);
        if (hasActiveDeployment && tokenContext === DeviceTokenContext.BROKKR_LIVE) {
          return 'offline';
        }
        return hasActiveDeployment ? 'provisioned' : 'inventory';
      }
      case ServerLifecycleStatus.DEPROVISIONING:
        if (tokenContext === DeviceTokenContext.DEPLOYMENT_OS || tokenContext === null) {
          this.logger.warn(
            `Deployed-OS phone-home for device ${device.id} while DEPROVISIONING — ` +
              `the provisioned OS booted again (deprovision wipe likely failed)`,
          );
          return 'failed';
        }
        return 'deprovisioning';
      default: {
        if (lifecycle) return serverLifecycleToSlug(lifecycle);
        const hasActiveDeployment = await this.phoneHomeRepository.hasActiveDeployment(device.id);
        return hasActiveDeployment ? 'provisioned' : 'inventory';
      }
    }
  }

  // The prior OS keeps a valid token until the new one is promoted, so while a newer token is still PENDING its
  // phone-home proves liveness only and must not complete the provision on the new OS's behalf.
  private async isSupersededDeploymentOsToken(deviceId: string, tokenId: string | null): Promise<boolean> {
    if (!tokenId) {
      return false;
    }
    return this.deviceTokensService.hasOtherPendingDeploymentOsToken(deviceId, tokenId);
  }
}
