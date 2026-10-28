import type { PluginPhoneHomeProcessing } from '@hydrahost/plugin-sdk';
import { Injectable } from '@nestjs/common';
import { DeviceTokenContext } from '@repo/database';

import { ContextService } from '../common/context/context.service';
import { DeviceTokensService } from '../device-tokens/device-tokens.service';
import { authenticatePhoneHomeBearer } from './phone-home/phone-home-bearer';
import { PhoneHomeService } from './phone-home/phone-home.service';

@Injectable()
export class HostPluginPhoneHomeProcessing implements PluginPhoneHomeProcessing {
  constructor(
    private readonly phoneHome: PhoneHomeService,
    private readonly deviceTokens: DeviceTokensService,
    private readonly context: ContextService,
  ) {}

  async processLegacyPhoneHome(deviceId: string): Promise<void> {
    await this.phoneHome.execute(deviceId, DeviceTokenContext.DEPLOYMENT_OS);
  }

  async handleBearerPhoneHome(input: {
    authorizationHeader: string;
    ip: string | null;
    userAgent: string | null;
  }): Promise<void> {
    const identity = await authenticatePhoneHomeBearer(this.deviceTokens, this.context, {
      authorization: input.authorizationHeader,
      ip: input.ip,
      userAgent: input.userAgent,
    });
    await this.phoneHome.execute(identity.deviceId);
  }
}
