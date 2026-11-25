import { Injectable } from '@nestjs/common';
import { ServerLifecycleStatus } from '@repo/database';
import type { CollectorContext, DeviceMutation } from '../collectors/collector.types';
import type { Composer } from './composer.types';

export const LIFECYCLE_RESET_FROM: ServerLifecycleStatus[] = [
  ServerLifecycleStatus.DEPROVISIONING,
  ServerLifecycleStatus.INVENTORY,
  ServerLifecycleStatus.OFFLINE,
];

@Injectable()
export class LifecycleComposer implements Composer {
  readonly name = 'lifecycle';

  async compose(ctx: CollectorContext): Promise<DeviceMutation> {
    const current = ctx.device.server?.lifecycleStatus ?? null;

    if (current !== null && LIFECYCLE_RESET_FROM.includes(current)) {
      return { resetLifecycle: true };
    }

    return {};
  }
}
