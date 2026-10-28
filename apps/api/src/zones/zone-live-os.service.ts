import { Injectable, NotFoundException } from '@nestjs/common';
import type { UpdateZoneLiveOs, ZoneLiveOs } from '@repo/api-client';
import { Prisma } from '@repo/database';
import { isLiveOsSlug } from '@repo/utils';
import { LiveOsRepublisher } from 'src/brokkr-bridge/device-record/live-os-republisher.service';
import { LiveOsReader, requireLiveLayerId } from 'src/brokkr-bridge/device-record/live-os.reader';
import { ContextService } from 'src/common/context/context.service';
import { Logger } from 'src/common/decorators/logger.decorator';
import { LoggerService } from 'src/logger/logger.service';
import { PrismaClient } from 'src/prisma/prisma.client';

const ZONE_LIVE_OS_SELECT = { liveLayer: { select: { slug: true } } } as const satisfies Prisma.ZoneSelect;

@Injectable()
export class ZoneLiveOsService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly contextService: ContextService,
    private readonly liveOsReader: LiveOsReader,
    private readonly republisher: LiveOsRepublisher,
    @Logger(ZoneLiveOsService.name) private readonly logger: LoggerService,
  ) {}

  async getZoneLiveOs(zoneId: string): Promise<ZoneLiveOs> {
    this.contextService.requirePermission('zone', 'read');
    const zone = await this.prisma.zone.findUnique({
      where: { id: zoneId, organizationId: this.contextService.organizationId, deletedAt: null },
      select: ZONE_LIVE_OS_SELECT,
    });
    if (!zone) {
      throw new NotFoundException('Zone not found');
    }
    return this.present(zone.liveLayer?.slug ?? null);
  }

  async updateZoneLiveOs(zoneId: string, body: UpdateZoneLiveOs): Promise<ZoneLiveOs> {
    this.contextService.requirePermission('zone', 'update');
    const liveLayerId = body.liveOs ? await requireLiveLayerId(this.prisma, body.liveOs) : null;

    let zone: Prisma.ZoneGetPayload<{ select: typeof ZONE_LIVE_OS_SELECT }>;
    try {
      zone = await this.prisma.zone.update({
        where: { id: zoneId, organizationId: this.contextService.organizationId, deletedAt: null },
        data: { liveLayerId },
        select: ZONE_LIVE_OS_SELECT,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new NotFoundException('Zone not found');
      }
      throw error;
    }

    const audit = this.contextService.buildAuditPayload();
    this.logger.log(
      `Live OS for zone ${zoneId} set to ${body.liveOs ?? 'platform default'} | actor=${audit.triggeredByEmail} (${audit.triggeredBy})`,
    );
    await this.republisher.enqueue({ level: 'zone', zoneId });
    return this.present(zone.liveLayer?.slug ?? null);
  }

  private async present(zoneSlug: string | null): Promise<ZoneLiveOs> {
    return {
      liveOs: isLiveOsSlug(zoneSlug) ? zoneSlug : null,
      platformDefault: await this.liveOsReader.platformDefault(),
      options: await this.liveOsReader.options(),
    };
  }
}
