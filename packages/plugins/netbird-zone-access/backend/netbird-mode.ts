import { ServiceUnavailableException } from '@nestjs/common';

import type { NetbirdZoneAccessConfig } from '../schemas';

export function isPlanMode(config: Pick<NetbirdZoneAccessConfig, 'mode'>): boolean {
  return config.mode === 'plan';
}

export class NetbirdPlanModeException extends ServiceUnavailableException {
  constructor(refused: string) {
    super(
      `${refused} is refused: the NetBird plugin runs in plan mode (NETBIRD_MODE=plan) and sends no write to NetBird`,
    );
  }
}
