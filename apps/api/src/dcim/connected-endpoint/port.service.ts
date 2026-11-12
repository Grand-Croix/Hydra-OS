import type { Connection, TagSummary } from '@repo/api-client';
import type { CableTerminationType, TagObjectType } from '@repo/database';
import type { PaginatedResult, PaginationQuery } from '@repo/database/pagination';
import { NOT_CABLED } from '@repo/device-domain';
import type { TagAssignmentRepository } from '@repo/tags';
import type { PortCascadeService } from '../cable/port-cascade.service';
import { ConnectedEndpointService } from './connected-endpoint.service';

export interface PortRecords<R, C, U> {
  listPaginated(query: PaginationQuery): Promise<PaginatedResult<R>>;
  findByIdOrThrow(id: string): Promise<R>;
  createForDevice(deviceId: string, input: C): Promise<R>;
  updateById(id: string, input: U): Promise<R>;
  deleteById(id: string): Promise<void>;
}

export interface PortTags {
  repository: TagAssignmentRepository;
  objectType: TagObjectType;
}

/** CRUD over one port table with the cable far end, and the tags for taggable kinds, resolved on every read. */
export abstract class PortService<R extends { data: { id?: string } }, T, C, U> {
  protected constructor(
    private readonly connectedEndpoints: ConnectedEndpointService,
    private readonly cascade: PortCascadeService,
    private readonly type: CableTerminationType,
    private readonly records: PortRecords<R, C, U>,
    private readonly toResponse: (record: R, connection: Connection, tags: TagSummary[]) => T,
    private readonly tags?: PortTags,
  ) {}

  async list(query: PaginationQuery): Promise<{ data: T[]; meta: PaginatedResult<R>['meta'] }> {
    const page = await this.records.listPaginated(query);
    const ids = page.data.map((record) => record.data.id);
    const [connectionOf, tagsOf] = await Promise.all([
      this.connectedEndpoints.forPorts(this.type, ids),
      this.tagsFor(ids),
    ]);
    return {
      ...page,
      data: page.data.map((record) =>
        this.toResponse(record, connectionOf(record.data.id), tagsOf.get(record.data.id) ?? []),
      ),
    };
  }

  async findById(id: string): Promise<T> {
    return this.present(await this.records.findByIdOrThrow(id));
  }

  async create(deviceId: string, input: C): Promise<T> {
    return this.toResponse(await this.records.createForDevice(deviceId, input), NOT_CABLED, []);
  }

  async update(id: string, input: U): Promise<T> {
    return this.present(await this.records.updateById(id, input));
  }

  async delete(id: string, force = false): Promise<void> {
    if (force) {
      await this.cascade.forceDelete(this.type, id);
      return;
    }
    await this.records.deleteById(id);
  }

  private async present(record: R): Promise<T> {
    const [connection, tagsOf] = await Promise.all([
      this.connectedEndpoints.forPort(this.type, record.data.id),
      this.tagsFor([record.data.id]),
    ]);
    return this.toResponse(record, connection, tagsOf.get(record.data.id) ?? []);
  }

  private async tagsFor(ids: string[]): Promise<Map<string, TagSummary[]>> {
    return this.tags ? this.tags.repository.tagsByObject(this.tags.objectType, ids) : new Map();
  }
}
