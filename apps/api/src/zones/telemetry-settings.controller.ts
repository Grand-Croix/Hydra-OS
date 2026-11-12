import { Controller } from '@nestjs/common';
import { contract } from '@repo/api-client';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { TelemetrySettingsService } from './telemetry-settings.service';

@Controller()
export class TelemetrySettingsController {
  constructor(private readonly telemetrySettingsService: TelemetrySettingsService) {}

  @TsRestHandler(contract.getZoneTelemetrySettings)
  async getZoneTelemetrySettings() {
    return tsRestHandler(contract.getZoneTelemetrySettings, async ({ params }) => {
      const settings = await this.telemetrySettingsService.getZoneTelemetrySettings(params.zoneId);
      return { status: 200 as const, body: settings };
    });
  }

  @TsRestHandler(contract.updateZoneTelemetrySettings)
  async updateZoneTelemetrySettings() {
    return tsRestHandler(contract.updateZoneTelemetrySettings, async ({ params, body }) => {
      const settings = await this.telemetrySettingsService.updateZoneTelemetrySettings(params.zoneId, body);
      return { status: 200 as const, body: settings };
    });
  }

  @TsRestHandler(contract.listZoneTelemetryDevices)
  async listZoneTelemetryDevices() {
    return tsRestHandler(contract.listZoneTelemetryDevices, async ({ params, query }) => {
      const devices = await this.telemetrySettingsService.listZoneTelemetryDevices(params.zoneId, query);
      return { status: 200 as const, body: devices };
    });
  }

  @TsRestHandler(contract.updateZoneTelemetryDevice)
  async updateZoneTelemetryDevice() {
    return tsRestHandler(contract.updateZoneTelemetryDevice, async ({ params, body }) => {
      const device = await this.telemetrySettingsService.updateZoneTelemetryDevice(
        params.zoneId,
        params.deviceId,
        body,
      );
      return { status: 200 as const, body: device };
    });
  }
}
