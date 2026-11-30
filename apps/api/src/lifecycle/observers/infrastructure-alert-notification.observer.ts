import { HOST_PLUGIN_ID, PLUGIN_EVENT_BUS, type HydraOsEventMap, type PluginEventBus } from '@hydrahost/plugin-sdk';
import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { findZoneSupplierRecipients } from '@repo/utils';
import { getErrorMessage } from 'src/common/error-utils';
import 'src/events/hydraos-events.types';
import { NotificationService } from 'src/notifications/notification.service';
import { PrismaClient } from 'src/prisma/prisma.client';

@Injectable()
export class InfrastructureAlertNotificationObserver implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(InfrastructureAlertNotificationObserver.name);
  private readonly unsubscribers: Array<() => void> = [];

  constructor(
    @Inject(PLUGIN_EVENT_BUS) private readonly eventBus: PluginEventBus,
    private readonly notifications: NotificationService,
    private readonly prisma: PrismaClient,
  ) {}

  onModuleInit(): void {
    const opts = { pluginId: HOST_PLUGIN_ID };
    this.unsubscribers.push(
      this.eventBus.on('device.failed', (e) => this.handleDeviceFailed(e), opts),
      this.eventBus.on('zone.alert', (e) => this.handleZoneAlert(e), opts),
      this.eventBus.on('bridge.alert', (e) => this.handleZctrlAlert(e), opts),
      this.eventBus.on('deployment.fabric_failed', (e) => this.handleFabricFailed(e), opts),
    );
  }

  onModuleDestroy(): void {
    for (const off of this.unsubscribers) off();
    this.unsubscribers.length = 0;
  }

  private async handleDeviceFailed(event: HydraOsEventMap['device.failed']): Promise<void> {
    try {
      const deployment = event.deployment;
      if (!deployment) return;

      const user = await this.prisma.user.findUnique({
        where: { email: deployment.deployer.email },
        select: { id: true },
      });
      if (!user) {
        this.logger.warn(`Skipping device.failed notification: no user for deployer email on device ${event.deviceId}`);
        return;
      }

      await this.notifications.publish({
        type: 'device.failed',
        idempotencyKey: `device-failed:${event.deviceId}:${deployment.id}`,
        userIds: [user.id],
        organizationId: deployment.customerOrganizationId,
        title: 'Device failed',
        body: `Device ${event.deviceName} reported a failure while deployed.`,
        href: `/deployments/${deployment.id}`,
        threadKey: `device:${event.deviceId}`,
        channels: { inApp: true, email: true },
      });
    } catch (error) {
      this.logger.warn(`Failed to publish device.failed notification: ${getErrorMessage(error)}`);
    }
  }

  private async handleZoneAlert(event: HydraOsEventMap['zone.alert']): Promise<void> {
    try {
      const recipients = await this.recipientsForZone(event.zoneId);
      if (recipients.userIds.length === 0) return;

      await this.notifications.publish({
        type: 'zone.alert',
        idempotencyKey: `zone-alert:${event.zoneId}:${event.lastHeartbeatAt.toISOString()}`,
        userIds: recipients.userIds,
        organizationId: recipients.organizationId,
        title: 'Zone offline',
        body: `Zone ${event.zoneName} is offline. Last heartbeat ${event.lastHeartbeatAt.toISOString()} (${event.timeSinceHeartbeatSeconds}s ago). ${event.deviceCount} devices, ${event.activeRentalsCount} active rentals.`,
        href: `/dcim/zones/${event.zoneId}`,
        threadKey: `zone:${event.zoneId}`,
        channels: { inApp: true, email: true },
      });
    } catch (error) {
      this.logger.warn(`Failed to publish zone.alert notification: ${getErrorMessage(error)}`);
    }
  }

  private async handleZctrlAlert(event: HydraOsEventMap['bridge.alert']): Promise<void> {
    try {
      if (!event.zoneId) {
        this.logger.warn(`Skipping bridge.alert notification: missing zoneId for device ${event.deviceId}`);
        return;
      }

      const recipients = await this.recipientsForZone(event.zoneId);
      if (recipients.userIds.length === 0) return;

      await this.notifications.publish({
        type: 'bridge.alert',
        idempotencyKey: `bridge-alert:${event.deviceId}:${event.lastSeenAt.toISOString()}`,
        userIds: recipients.userIds,
        organizationId: recipients.organizationId,
        title: 'Zone controller offline',
        body: `Zone controller ${event.instanceId} in zone ${event.zoneName} is offline. Last seen ${event.lastSeenAt.toISOString()} (${event.timeSinceLastSeenSeconds}s ago).`,
        href: `/dcim/zones/${event.zoneId}`,
        threadKey: `bridge:${event.deviceId}`,
        channels: { inApp: true, email: true },
      });
    } catch (error) {
      this.logger.warn(`Failed to publish bridge.alert notification: ${getErrorMessage(error)}`);
    }
  }

  private async handleFabricFailed(event: HydraOsEventMap['deployment.fabric_failed']): Promise<void> {
    try {
      const recipients = await this.recipientsForZone(event.zoneId);
      if (recipients.userIds.length === 0) return;

      const verb = event.operation === 'apply' ? 'join' : 'leave';
      await this.notifications.publish({
        type: 'deployment.fabric_failed',
        idempotencyKey: `fabric-failed:${event.deploymentId}:${event.planId}`,
        userIds: recipients.userIds,
        organizationId: recipients.organizationId,
        title: 'InfiniBand partition update failed',
        body:
          `Host ${event.deviceId ?? 'unknown'} could not ${verb} InfiniBand partition ${event.pkey ?? 'unknown'} ` +
          `for deployment ${event.deploymentId} (${event.errorCode}): ${event.message}`,
        href: `/dcim/zones/${event.zoneId}`,
        threadKey: `fabric:${event.deploymentId}`,
        channels: { inApp: true, email: true },
      });
    } catch (error) {
      this.logger.warn(`Failed to publish deployment.fabric_failed notification: ${getErrorMessage(error)}`);
    }
  }

  private recipientsForZone(zoneId: string) {
    return findZoneSupplierRecipients(
      zoneId,
      (args) => this.prisma.device.findMany(args),
      (args) => this.prisma.member.findMany(args),
    );
  }
}
