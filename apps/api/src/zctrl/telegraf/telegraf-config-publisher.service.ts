import { Injectable } from '@nestjs/common';
import {
  settingsFromRows,
  TELEGRAF_ZONE_CONFIG_KEY,
  telegrafAtomFrom,
  zoneTelegrafConfigSchema,
  type ZoneTelegrafConfig,
} from '@repo/monitoring-common';
import { groupBy } from '@repo/utils';
import { Logger } from 'src/common/decorators/logger.decorator';
import { getErrorMessage } from 'src/common/error-utils';
import { ConfigAtomWriter } from 'src/common/redis';
import { LoggerService } from 'src/logger/logger.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { MonitoringEventsService } from './monitoring-events.service';

// no ttl: zone controllers point-read `{zoneUuid}:config:telegraf` with no render-on-miss backstop.
const TTL_TELEGRAF_CONFIG_SECONDS = 0;

export interface TelegrafZoneConfigEntry {
  zoneId: string;
  atom: ZoneTelegrafConfig;
}

@Injectable()
export class TelegrafConfigPublisherService {
  private readonly unannounced = new Set<string>();
  private readonly unpublished = new Set<string>();

  constructor(
    private readonly prisma: PrismaClient,
    private readonly atomWriter: ConfigAtomWriter,
    private readonly events: MonitoringEventsService,
    @Logger(TelegrafConfigPublisherService.name) private readonly logger: LoggerService,
  ) {}

  // non-throwing: an atom-publish hiccup must never fail the caller's own write; retryFailed heals it.
  async publishZone(zoneId: string): Promise<void> {
    try {
      const [entry] = await this.derive(zoneId);
      if (entry === undefined) {
        await this.clear(zoneId);
      } else {
        await this.write(entry);
      }
      this.unpublished.delete(zoneId);
    } catch (error) {
      this.unpublished.add(zoneId);
      this.logger.warn(
        `Telegraf config publish failed for zone ${zoneId} (retried each minute): ${getErrorMessage(error)}`,
      );
    }
  }

  async write(entry: TelegrafZoneConfigEntry): Promise<boolean> {
    const result = await this.atomWriter.writeAtomJson(
      entry.zoneId,
      TELEGRAF_ZONE_CONFIG_KEY,
      entry.atom,
      zoneTelegrafConfigSchema,
      TTL_TELEGRAF_CONFIG_SECONDS,
      { request_id: null },
    );
    if (!result.written) return false;
    this.logger.log(
      `Wrote telegraf config for zone ${entry.zoneId} (paused=${entry.atom.pausedDeviceIds.length}, addendum=${entry.atom.addendum !== null})`,
    );
    await this.announce(entry.zoneId);
    return true;
  }

  // zone controllers don't poll the atom, so a lost announcement is retried each minute
  async announce(zoneId: string): Promise<void> {
    try {
      await this.events.telegrafConfigChanged(zoneId);
      this.unannounced.delete(zoneId);
    } catch (error) {
      this.unannounced.add(zoneId);
      this.logger.warn(`Telegraf config change announcement failed for zone ${zoneId}: ${getErrorMessage(error)}`);
    }
  }

  async retryFailed(): Promise<void> {
    for (const zoneId of [...this.unpublished]) await this.publishZone(zoneId);
    for (const zoneId of [...this.unannounced]) await this.announce(zoneId);
  }

  async clear(zoneId: string): Promise<void> {
    await this.atomWriter.delKey(zoneId, TELEGRAF_ZONE_CONFIG_KEY);
    this.unannounced.delete(zoneId);
    await this.events.removeZone(zoneId);
  }

  readPublished(zoneId: string): Promise<ZoneTelegrafConfig | null> {
    return this.atomWriter.readAtom(zoneId, TELEGRAF_ZONE_CONFIG_KEY, zoneTelegrafConfigSchema);
  }

  // every live zone gets an atom (all-null = defaults) so a zone controller never waits on a missing key.
  async derive(zoneId?: string): Promise<TelegrafZoneConfigEntry[]> {
    const zones = await this.prisma.zone.findMany({
      where: { deletedAt: null, ...(zoneId ? { id: zoneId } : {}) },
      select: { id: true },
    });
    if (zones.length === 0) return [];
    const zoneIds = zones.map((zone) => zone.id);

    const [rows, paused] = await Promise.all([
      this.prisma.zoneMonitoring.findMany({
        where: { zoneId: { in: zoneIds } },
        select: { zoneId: true, key: true, value: true },
      }),
      this.prisma.device.findMany({
        where: { monitoringPaused: true, deletedAt: null, zoneId: { in: zoneIds } },
        select: { id: true, zoneId: true },
        orderBy: { id: 'asc' },
      }),
    ]);
    const rowsByZone = groupBy(rows, (row) => row.zoneId);
    const pausedByZone = groupBy(paused, (device) => device.zoneId);

    return zoneIds.map((id) => ({
      zoneId: id,
      atom: telegrafAtomFrom(
        settingsFromRows(rowsByZone.get(id) ?? []),
        (pausedByZone.get(id) ?? []).map((device) => device.id),
      ),
    }));
  }
}
