import { Injectable } from '@nestjs/common';
import { DeviceTelemetrySync } from '@repo/lifecycle';
import { ContextService } from 'src/common/context/context.service';
import { Logger } from 'src/common/decorators/logger.decorator';
import type { DeviceCoreChange } from 'src/common/device-core-patch.util';
import { LoggerService } from 'src/logger/logger.service';

@Injectable()
export class DeviceCoreUpdateEffects {
  constructor(
    private readonly contextService: ContextService,
    private readonly deviceTelemetrySync: DeviceTelemetrySync,
    @Logger(DeviceCoreUpdateEffects.name) private readonly logger: LoggerService,
  ) {}

  /** Audits a saved change; a core change also refreshes the telemetry atom, dropping the one in the zone it left. */
  applied({ deviceId, fields, displayFields, previousZoneId }: DeviceCoreChange): void {
    if (fields.length === 0 && displayFields.length === 0) return;

    if (fields.length > 0) {
      this.deviceTelemetrySync.markDirty([deviceId], {
        previousZoneId: fields.includes('zoneId') ? previousZoneId : null,
      });
    }
    const audit = this.contextService.buildAuditPayload();
    this.logger.log(
      `Device ${deviceId} updated: ${[...fields, ...displayFields].join(', ')} | actor=${audit.triggeredByEmail} (${audit.triggeredBy})`,
    );
  }
}
