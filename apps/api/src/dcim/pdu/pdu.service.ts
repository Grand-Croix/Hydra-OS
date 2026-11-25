import { Injectable } from '@nestjs/common';
import { ActiveRecordRegistry } from '@repo/active-record';
import type { Pdu, PduListResponse, PduPowerUtilizationResponse, PdusQuery, UpdatePduRequest } from '@repo/api-client';
import { Prisma } from '@repo/database';
import { loadDeviceCoreExtras, loadPduPowerUtilization } from '@repo/device-domain';
import { DeviceTelemetrySync } from '@repo/lifecycle';
import { TagAssignmentRepository } from '@repo/tags';
import { DeviceCoreUpdateEffects } from 'src/device-telemetry/device-core-update-effects.service';
import { PduPresenter } from './pdu.presenter';
import { PduRecord } from './pdu.record';

@Injectable()
export class PduService {
  constructor(
    private readonly tagAssignments: TagAssignmentRepository,
    private readonly deviceTelemetrySync: DeviceTelemetrySync,
    private readonly deviceCoreEffects: DeviceCoreUpdateEffects,
  ) {}

  async list(query: PdusQuery): Promise<PduListResponse> {
    const result = await PduRecord.listPaginated(query);
    const extras = await this.extras(result.data.map((row) => row.id));
    return { data: result.data.map((row) => PduPresenter.toResponse(row, extras(row.id))), meta: result.meta };
  }

  async findByDeviceId(deviceId: string): Promise<Pdu> {
    return this.present(PduRecord.findByDeviceIdOrThrow(deviceId, { includeDeleted: true }), deviceId);
  }

  async update(deviceId: string, body: UpdatePduRequest): Promise<Pdu> {
    const { record, change } = await PduRecord.updateByDeviceId(deviceId, body);
    this.deviceCoreEffects.applied(change);
    return this.present(record, deviceId);
  }

  async decommission(deviceId: string): Promise<void> {
    await PduRecord.decommissionByDeviceId(deviceId);
    this.deviceTelemetrySync.markDirty([deviceId]);
  }

  async powerUtilization(deviceId: string): Promise<PduPowerUtilizationResponse> {
    const record = await PduRecord.findByDeviceIdOrThrow(deviceId);
    return loadPduPowerUtilization(
      ActiveRecordRegistry.client,
      deviceId,
      Prisma.sql` AND fd."supplierId" IS NOT DISTINCT FROM ${record.data.supplierId}`,
    );
  }

  private extras(deviceIds: string[]) {
    return loadDeviceCoreExtras(ActiveRecordRegistry.client, this.tagAssignments, deviceIds);
  }

  private async present(pending: PduRecord | Promise<PduRecord>, deviceId: string): Promise<Pdu> {
    const [record, extras] = await Promise.all([pending, this.extras([deviceId])]);
    return PduPresenter.toResponse(record.data, extras(deviceId));
  }
}
