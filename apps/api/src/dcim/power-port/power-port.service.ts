import { Injectable } from '@nestjs/common';
import type { DcimPowerPort } from '@repo/api-client';
import type { PaginationQuery } from '@repo/database/pagination';
import { POWER_PORT_TABLE } from '@repo/device-domain';
import { TagAssignmentRepository } from '@repo/tags';
import { PortCascadeService } from '../cable/port-cascade.service';
import { ConnectedEndpointService } from '../connected-endpoint/connected-endpoint.service';
import { PortService } from '../connected-endpoint/port.service';
import { PowerPortPresenter } from './power-port.presenter';
import { CreatePowerPortInput, PowerPortRecord, UpdatePowerPortInput } from './power-port.record';

@Injectable()
export class PowerPortService extends PortService<
  PowerPortRecord,
  DcimPowerPort,
  CreatePowerPortInput,
  UpdatePowerPortInput
> {
  constructor(
    connectedEndpoints: ConnectedEndpointService,
    cascade: PortCascadeService,
    tagAssignments: TagAssignmentRepository,
  ) {
    super(
      connectedEndpoints,
      cascade,
      POWER_PORT_TABLE.terminationType,
      PowerPortRecord,
      PowerPortPresenter.toResponse,
      {
        repository: tagAssignments,
        objectType: POWER_PORT_TABLE.tagObjectType,
      },
    );
  }

  override async list(query: PaginationQuery) {
    const page = await super.list(query);
    return { ...page, data: await this.withFeedSides(page.data) };
  }

  override async create(deviceId: string, input: CreatePowerPortInput): Promise<DcimPowerPort> {
    const [port] = await this.withFeedSides([await super.create(deviceId, input)]);
    return port;
  }

  override async findById(id: string): Promise<DcimPowerPort> {
    const [port] = await this.withFeedSides([await super.findById(id)]);
    return port;
  }

  override async update(id: string, input: UpdatePowerPortInput): Promise<DcimPowerPort> {
    const [port] = await this.withFeedSides([await super.update(id, input)]);
    return port;
  }

  /** A port whose own label names no feed takes the feed of the outlet its cable lands on. */
  private async withFeedSides(ports: DcimPowerPort[]): Promise<DcimPowerPort[]> {
    const feedSides = await PowerPortRecord.feedSides(ports.map((port) => port.id));
    return ports.map((port) => ({ ...port, feedSide: feedSides.get(port.id) ?? null }));
  }
}
