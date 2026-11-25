import { BadRequestException, Injectable } from '@nestjs/common';
import type { ZoneLiveOs } from '@repo/api-client';
import { isLiveOsSlug } from '@repo/utils';
import { PrismaClient } from 'src/prisma/prisma.client';
import { LiveOsRepublisher } from './live-os-republisher.service';
import { LiveOsReader, requireLiveLayerId } from './live-os.reader';

/** A zone's own live OS; callers check permissions and pass the organization they are scoped to, if any. */
@Injectable()
export class ZoneLiveOsStore {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly liveOsReader: LiveOsReader,
    private readonly republisher: LiveOsRepublisher,
  ) {}

  /** Null when the zone is missing, deleted or outside the organization. */
  async get(zoneId: string, organizationId?: string): Promise<ZoneLiveOs | null> {
    const zone = await this.prisma.zone.findUnique({
      where: { id: zoneId, deletedAt: null, ...(organizationId ? { organizationId } : {}) },
      select: { liveLayer: { select: { slug: true } } },
    });
    return zone ? this.present(zone.liveLayer?.slug ?? null) : null;
  }

  /** Writes the setting and republishes the zone's boot records; null when the zone is not found. */
  async set(zoneId: string, liveOs: string | null, organizationId?: string): Promise<ZoneLiveOs | null> {
    let liveLayerId: string | null = null;
    if (liveOs !== null) {
      if (!isLiveOsSlug(liveOs)) throw new BadRequestException(`'${liveOs}' is not a live OS layer`);
      liveLayerId = await requireLiveLayerId(this.prisma, liveOs);
    }
    const { count } = await this.prisma.zone.updateMany({
      where: { id: zoneId, deletedAt: null, ...(organizationId ? { organizationId } : {}) },
      data: { liveLayerId },
    });
    if (count === 0) return null;
    await this.republisher.enqueue({ level: 'zone', zoneId });
    return this.present(liveOs);
  }

  private async present(slug: string | null): Promise<ZoneLiveOs> {
    const [platformDefault, options] = await Promise.all([
      this.liveOsReader.platformDefault(),
      this.liveOsReader.options(),
    ]);
    return { liveOs: isLiveOsSlug(slug) ? slug : null, platformDefault, options };
  }
}
