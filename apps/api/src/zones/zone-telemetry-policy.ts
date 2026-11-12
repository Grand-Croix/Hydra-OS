import type { ZoneTelemetryPolicy } from '@hydrahost/plugin-sdk';

export type { ZoneTelemetryPolicy };

export const ZONE_TELEMETRY_POLICY = 'ZONE_TELEMETRY_POLICY';

export class HubZoneTelemetryPolicy implements ZoneTelemetryPolicy {
  hubTabEnabled(): boolean {
    return true;
  }
}
