import { Injectable, NotFoundException } from '@nestjs/common';
import type { UpdateZoneLiveOs, ZoneLiveOs } from '@repo/api-client';
import { ContextService } from 'src/common/context/context.service';
import { Logger } from 'src/common/decorators/logger.decorator';
import { LoggerService } from 'src/logger/logger.service';
import { ZoneLiveOsStore } from 'src/zctrl/device-record/zone-live-os.store';

@Injectable()
export class ZoneLiveOsService {
  constructor(
    private readonly contextService: ContextService,
    private readonly store: ZoneLiveOsStore,
    @Logger(ZoneLiveOsService.name) private readonly logger: LoggerService,
  ) {}

  async getZoneLiveOs(zoneId: string): Promise<ZoneLiveOs> {
    this.contextService.requirePermission('zone', 'read');
    const liveOs = await this.store.get(zoneId, this.contextService.organizationId);
    if (!liveOs) throw new NotFoundException('Zone not found');
    return liveOs;
  }

  async updateZoneLiveOs(zoneId: string, body: UpdateZoneLiveOs): Promise<ZoneLiveOs> {
    this.contextService.requirePermission('zone', 'update');
    const liveOs = await this.store.set(zoneId, body.liveOs, this.contextService.organizationId);
    if (!liveOs) throw new NotFoundException('Zone not found');

    const audit = this.contextService.buildAuditPayload();
    this.logger.log(
      `Live OS for zone ${zoneId} set to ${body.liveOs ?? 'platform default'} | actor=${audit.triggeredByEmail} (${audit.triggeredBy})`,
    );
    return liveOs;
  }
}
