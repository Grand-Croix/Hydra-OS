import { Injectable } from '@nestjs/common';
import type {
  BulkUpdateDeviceInterfacesRequest,
  DcimInterface,
  DcimInterfaceDetail,
  DcimInterfaceListQuery,
  DcimInterfaceListResponse,
} from '@repo/api-client';
import { CableTerminationType, TagObjectType } from '@repo/database';
import { describeReleasedSlots } from '@repo/device-domain';
import { DeviceTelemetrySync } from '@repo/lifecycle';
import { TagAssignmentRepository } from '@repo/tags';
import { NetplanLiveInvalidatorService } from 'src/brokkr-bridge/netplan/netplan-live-invalidator.service';
import { ContextService } from 'src/common/context/context.service';
import { Logger } from 'src/common/decorators/logger.decorator';
import { LoggerService } from 'src/logger/logger.service';
import { PortCascadeService } from '../cable/port-cascade.service';
import { ConnectedEndpointService } from '../connected-endpoint/connected-endpoint.service';
import { InterfacePresenter } from './interface.presenter';
import { CreateInterfaceInput, InterfaceRecord, UpdateInterfaceInput } from './interface.record';

@Injectable()
export class InterfaceService {
  constructor(
    private readonly netplanLive: NetplanLiveInvalidatorService,
    private readonly tagAssignments: TagAssignmentRepository,
    private readonly connectedEndpoints: ConnectedEndpointService,
    private readonly cascade: PortCascadeService,
    private readonly contextService: ContextService,
    @Logger(InterfaceService.name) private readonly logger: LoggerService,
    private readonly deviceTelemetrySync: DeviceTelemetrySync,
  ) {}

  async list(query: DcimInterfaceListQuery): Promise<DcimInterfaceListResponse> {
    const result = await InterfaceRecord.listPaginated(query);
    return { ...result, data: await this.presentAll(result.data) };
  }

  async findById(id: string): Promise<DcimInterfaceDetail> {
    const record = await InterfaceRecord.findByIdOrThrow(id);
    const [tags, connection] = await Promise.all([
      this.tagsFor([id]),
      this.connectedEndpoints.forPort(CableTerminationType.INTERFACE, id),
    ]);
    return InterfacePresenter.toDetail(record, tags.get(id) ?? [], connection);
  }

  async create(deviceId: string, input: CreateInterfaceInput): Promise<DcimInterfaceDetail> {
    const record = await InterfaceRecord.createForDevice(deviceId, input);
    this.deviceTelemetrySync.markDirty([deviceId]);
    await this.netplanLive.forDevice(deviceId);
    return this.findById(record.data.id);
  }

  async update(id: string, input: UpdateInterfaceInput): Promise<DcimInterfaceDetail> {
    const record = await InterfaceRecord.updateById(id, input);
    this.deviceTelemetrySync.markDirty([record.data.deviceId]);
    await this.netplanLive.forDevice(record.data.deviceId);
    return this.findById(id);
  }

  async delete(id: string, force = false) {
    const { deviceId, releasedDeviceIds } = force
      ? await this.cascade.forceDelete(CableTerminationType.INTERFACE, id)
      : await InterfaceRecord.deleteById(id);
    this.logReleasedSlots(`Interface ${id} deleted`, releasedDeviceIds);
    this.deviceTelemetrySync.markDirty([deviceId, ...releasedDeviceIds]);
    await this.netplanLive.forDevice(deviceId);
  }

  async listForDevice(deviceId: string): Promise<DcimInterface[]> {
    return this.presentAll(await InterfaceRecord.listForDevice(deviceId));
  }

  async bulkApply(deviceId: string, input: BulkUpdateDeviceInterfacesRequest): Promise<void> {
    const { releasedDeviceIds } = await InterfaceRecord.bulkApplyForDevice(deviceId, {
      deletes: input.deletes,
      updates: input.updates.map(({ id, ...data }) => ({ id, data })),
      creates: input.creates,
    });
    this.logReleasedSlots(`Interfaces ${input.deletes.join(', ')} of device ${deviceId} deleted`, releasedDeviceIds);
    this.deviceTelemetrySync.markDirty([deviceId, ...releasedDeviceIds]);
    await this.netplanLive.forDevice(deviceId);
  }

  private logReleasedSlots(cause: string, releasedDeviceIds: string[]) {
    if (releasedDeviceIds.length === 0) return;
    const audit = this.contextService.buildAuditPayload();
    this.logger.log(
      `${cause}${describeReleasedSlots(releasedDeviceIds)} | actor=${audit.triggeredByEmail} (${audit.triggeredBy})`,
    );
  }

  private tagsFor(interfaceIds: string[]) {
    return this.tagAssignments.tagsByObject(TagObjectType.INTERFACE, interfaceIds);
  }

  private async presentAll(records: InterfaceRecord[]): Promise<DcimInterface[]> {
    const ids = records.map((r) => r.data.id);
    const [tags, connectionOf] = await Promise.all([
      this.tagsFor(ids),
      this.connectedEndpoints.forPorts(CableTerminationType.INTERFACE, ids),
    ]);
    return records.map((r) => InterfacePresenter.toResponse(r, tags.get(r.data.id) ?? [], connectionOf(r.data.id)));
  }
}
