import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { ContextService } from 'src/common/context/context.service';
import { readHeaderValue } from 'src/device-tokens/bearer-token.utils';
import { DeviceTokensService } from 'src/device-tokens/device-tokens.service';

import { authenticatePhoneHomeBearer } from './phone-home-bearer';

export interface PhoneHomeRequest extends Request {
  phoneHome: {
    deviceId: string;
  };
}

@Injectable()
export class PhoneHomeGuard implements CanActivate {
  constructor(
    private readonly deviceTokensService: DeviceTokensService,
    private readonly contextService: ContextService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<PhoneHomeRequest>();

    const deviceIdentity = await authenticatePhoneHomeBearer(this.deviceTokensService, this.contextService, {
      authorization: request.headers?.authorization,
      ip: request.ip,
      userAgent: readHeaderValue(request.headers?.['user-agent']),
    });

    request.phoneHome = {
      deviceId: deviceIdentity.deviceId,
    };

    return true;
  }
}
