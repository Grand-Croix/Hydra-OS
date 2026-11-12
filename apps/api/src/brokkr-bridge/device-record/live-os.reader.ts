import { BadRequestException, Injectable } from '@nestjs/common';
import { JobType } from '@repo/database';
import { isLiveOsSlug, LIVE_OS_SLUGS, resolveLiveOs, type LiveOsSlug, type ResolvedLiveOs } from '@repo/utils';
import { PrismaClient } from 'src/prisma/prisma.client';
import { commissionLiveLayerId } from 'src/utils/commission-job-payload';
import { OPEN_COMMISSION_JOB_STATUSES } from 'src/utils/settle-commission-job';

export const PLATFORM_SETTINGS_ID = 'singleton';

export async function requireLiveLayerId(prisma: Pick<PrismaClient, 'layer'>, slug: LiveOsSlug): Promise<string> {
  const layer = await prisma.layer.findUnique({ where: { slug }, select: { id: true } });
  if (!layer) {
    throw new BadRequestException(`Live OS layer ${slug} is not in the layer catalog; seed the layer manifest first`);
  }
  return layer.id;
}

@Injectable()
export class LiveOsReader {
  constructor(private readonly prisma: PrismaClient) {}

  async forDevice(deviceId: string): Promise<ResolvedLiveOs> {
    const device = await this.prisma.device.findUnique({
      where: { id: deviceId },
      select: {
        server: { select: { liveLayer: { select: { slug: true } } } },
        zone: { select: { liveLayer: { select: { slug: true } } } },
      },
    });
    return resolveLiveOs({
      server: device?.server?.liveLayer?.slug ?? null,
      commission: device?.server ? null : await this.openCommissionSlug(deviceId),
      zone: device?.zone?.liveLayer?.slug ?? null,
      platform: await this.platformSlug(),
    });
  }

  async forZone(zoneId: string): Promise<ResolvedLiveOs> {
    const zone = await this.prisma.zone.findUnique({
      where: { id: zoneId },
      select: { liveLayer: { select: { slug: true } } },
    });
    return resolveLiveOs({
      server: null,
      commission: null,
      zone: zone?.liveLayer?.slug ?? null,
      platform: await this.platformSlug(),
    });
  }

  async platformSlug(): Promise<string | null> {
    const settings = await this.prisma.platformSettings.findUnique({
      where: { id: PLATFORM_SETTINGS_ID },
      select: { defaultLiveLayer: { select: { slug: true } } },
    });
    return settings?.defaultLiveLayer?.slug ?? null;
  }

  async platformDefault(): Promise<LiveOsSlug> {
    return resolveLiveOs({ server: null, commission: null, zone: null, platform: await this.platformSlug() }).slug;
  }

  async options(): Promise<Array<{ slug: LiveOsSlug; name: string }>> {
    const rows = await this.prisma.layer.findMany({
      where: { slug: { in: [...LIVE_OS_SLUGS] } },
      select: { slug: true, name: true },
      orderBy: { slug: 'asc' },
    });
    return rows.flatMap((row) => (isLiveOsSlug(row.slug) ? [{ slug: row.slug, name: row.name }] : []));
  }

  private async openCommissionSlug(deviceId: string): Promise<string | null> {
    const job = await this.prisma.job.findUnique({
      where: { id: deviceId, jobType: JobType.Commission, status: { in: OPEN_COMMISSION_JOB_STATUSES } },
      select: { job: true },
    });
    const liveLayerId = commissionLiveLayerId(job?.job);
    if (liveLayerId === null) return null;
    const layer = await this.prisma.layer.findUnique({ where: { id: liveLayerId }, select: { slug: true } });
    return layer?.slug ?? null;
  }
}
