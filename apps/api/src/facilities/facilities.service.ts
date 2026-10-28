import { Injectable } from '@nestjs/common';
import type {
  CreateFacilityRequest,
  Facility,
  FacilityDetail,
  FacilityListQuery,
  FacilityListResponse,
  UpdateFacilityRequest,
} from '@repo/api-client';
import { ContextService } from 'src/common/context/context.service';
import { Logger } from 'src/common/decorators/logger.decorator';
import { LoggerService } from 'src/logger/logger.service';
import { FacilityPresenter } from './facility.presenter';
import { FacilityRecord } from './facility.record';

@Injectable()
export class FacilitiesService {
  constructor(
    private readonly contextService: ContextService,
    @Logger(FacilitiesService.name) private readonly logger: LoggerService,
  ) {}

  async list(query: FacilityListQuery): Promise<FacilityListResponse> {
    const page = await FacilityRecord.listPaginated(query);
    return { ...page, data: page.data.map((record) => FacilityPresenter.toResponse(record)) };
  }

  async findById(id: string): Promise<FacilityDetail> {
    return FacilityPresenter.toDetailResponse(await FacilityRecord.findByIdOrThrow(id));
  }

  async create(input: CreateFacilityRequest): Promise<Facility> {
    this.contextService.requireInstanceOperator();
    const record = await FacilityRecord.createOne(input);
    this.audit('created', record);
    return FacilityPresenter.toResponse(record);
  }

  async update(id: string, input: UpdateFacilityRequest): Promise<Facility> {
    this.contextService.requireInstanceOperator();
    const record = await FacilityRecord.updateById(id, input);
    this.audit('updated', record);
    return FacilityPresenter.toResponse(record);
  }

  async delete(id: string): Promise<void> {
    this.contextService.requireInstanceOperator();
    const record = await FacilityRecord.deleteGuarded(id);
    this.audit('deleted', record);
  }

  private audit(verb: 'created' | 'updated' | 'deleted', record: FacilityRecord): void {
    const audit = this.contextService.buildAuditPayload();
    this.logger.log(`Facility ${verb}: ${record.data.id} | actor=${audit.triggeredByEmail} (${audit.triggeredBy})`);
  }
}
