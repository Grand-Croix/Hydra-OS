import { Injectable } from '@nestjs/common';
import { ActiveRecordRegistry } from '@repo/active-record';
import type {
  DcimCable,
  DcimCableListQuery,
  DcimCableListResponse,
  DcimCableTerminationInput,
  DcimCableTrace,
} from '@repo/api-client';
import { type CableSide, TagObjectType } from '@repo/database';
import { resolveCableEnds } from '@repo/device-domain';
import { TagAssignmentRepository } from '@repo/tags';
import { CABLE_PORT_TYPE_BY_SLUG, type CablePortSlug } from '@repo/utils';
import { ContextService } from 'src/common/context/context.service';
import { Logger } from 'src/common/decorators/logger.decorator';
import { LoggerService } from 'src/logger/logger.service';
import { CablePresenter } from './cable.presenter';
import { CableRecord, CreateCableInput, UpdateCableInput } from './cable.record';

@Injectable()
export class CableService {
  constructor(
    private readonly contextService: ContextService,
    private readonly tagAssignments: TagAssignmentRepository,
    @Logger(CableService.name) private readonly logger: LoggerService,
  ) {}

  private get supplierId(): string {
    return this.contextService.organizationId;
  }

  async list(query: DcimCableListQuery): Promise<DcimCableListResponse> {
    const result = await CableRecord.listPaginated(query, this.supplierId);
    return { ...result, data: await this.presentAll(result.data) };
  }

  async findById(id: string): Promise<DcimCable> {
    return this.present(await CableRecord.findByIdOrThrow(id, this.supplierId));
  }

  trace(portType: CablePortSlug, portId: string): Promise<DcimCableTrace> {
    return CableRecord.trace({ type: CABLE_PORT_TYPE_BY_SLUG[portType], id: portId }, this.supplierId);
  }

  async create(input: CreateCableInput): Promise<DcimCable> {
    const cable = await CableRecord.createWithTerminations(input, this.supplierId);
    this.audit(`Cable ${cable.data.id} created`);
    return this.present(cable);
  }

  async update(id: string, input: UpdateCableInput): Promise<DcimCable> {
    const cable = await CableRecord.updateById(id, input, this.supplierId);
    this.audit(`Cable ${id} updated | status=${cable.data.status}`);
    return this.present(cable);
  }

  async setTermination(id: string, side: CableSide, termination: DcimCableTerminationInput): Promise<DcimCable> {
    await CableRecord.setTermination(
      id,
      side,
      { terminationType: termination.type, terminationId: termination.id },
      this.supplierId,
    );
    this.audit(`Cable ${id} side ${side} connected | ${termination.type}:${termination.id}`);
    return this.findById(id);
  }

  async delete(id: string) {
    await CableRecord.deleteById(id, this.supplierId);
    this.audit(`Cable ${id} deleted`);
  }

  private async present(record: CableRecord): Promise<DcimCable> {
    const [cable] = await this.presentAll([record]);
    return cable;
  }

  private async presentAll(records: CableRecord[]): Promise<DcimCable[]> {
    const ids = records.map((record) => record.data.id);
    const [ends, tags] = await Promise.all([
      resolveCableEnds(ActiveRecordRegistry.client, ids),
      this.tagAssignments.tagsByObject(TagObjectType.CABLE, ids),
    ]);
    return records.map((record) =>
      CablePresenter.toResponse(record, ends(record.data.id), tags.get(record.data.id) ?? []),
    );
  }

  private audit(event: string) {
    const audit = this.contextService.buildAuditPayload();
    this.logger.log(`${event} | actor=${audit.triggeredByEmail} (${audit.triggeredBy})`);
  }
}
