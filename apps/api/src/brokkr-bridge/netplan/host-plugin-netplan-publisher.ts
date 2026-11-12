import type { PluginNetplanPublisher, PluginNetplanRefreshResult } from '@hydrahost/plugin-sdk';
import { Injectable } from '@nestjs/common';
import { NetplanPublisherService } from './netplan-publisher.service';

@Injectable()
export class HostPluginNetplanPublisher implements PluginNetplanPublisher {
  constructor(private readonly netplanPublisher: NetplanPublisherService) {}

  async refreshForDevice(input: { deviceId: string }): Promise<PluginNetplanRefreshResult> {
    return this.netplanPublisher.refreshForDevice(input.deviceId);
  }
}
