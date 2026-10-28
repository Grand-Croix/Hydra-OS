import { Inject, Injectable } from '@nestjs/common';
import type { ScannedDevice } from '@repo/api-client';
import type Redis from 'ioredis';
import { Logger } from 'src/common/decorators/logger.decorator';
import { getErrorMessage } from 'src/common/error-utils';
import { REDIS_CLIENT, scanKeys } from 'src/common/redis';
import { REDIS_KEYS } from 'src/common/redis/redis-keys';
import { LoggerService } from 'src/logger/logger.service';
import { z } from 'zod';

// the hash the iPXE chain handler writes for a machine no Device row claims; only these fields are read
export const DiscoveryPendingRecordSchema = z.object({
  mac: z.string().optional(),
  ipmi_mac: z.string().optional(),
  ip: z.string().optional(),
  ipmi_ip: z.string().optional(),
  serial: z.string().optional(),
  board_serial: z.string().optional(),
  chassis_serial: z.string().optional(),
  manufacturer: z.string().optional(),
});
export type DiscoveryPendingRecord = z.infer<typeof DiscoveryPendingRecordSchema>;

export interface DiscoveryPendingIndex {
  // keyed by the bare uppercase hex the scan reports for a BMC MAC
  byMac: Map<string, DiscoveryPendingRecord>;
  // keyed by the lowercase host, any prefix length stripped
  byIp: Map<string, DiscoveryPendingRecord>;
}

const bareMac = (mac: string): string => mac.replace(/[:-]/g, '').toUpperCase();

function normalizeDiscoveryIp(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  const host = s.includes('/') ? s.slice(0, s.indexOf('/')) : s;
  return host.trim().toLowerCase();
}

@Injectable()
export class DiscoveryPendingReader {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Logger(DiscoveryPendingReader.name) private readonly logger: Pick<LoggerService, 'warn'>,
  ) {}

  /** Every pending record of the zone, indexed by the MACs and addresses it names; a Redis failure throws. */
  async readIndex(zoneId: string): Promise<DiscoveryPendingIndex> {
    const index: DiscoveryPendingIndex = { byMac: new Map(), byIp: new Map() };
    const pendingKeys = await scanKeys(this.redis, REDIS_KEYS.discoveryPending(zoneId));
    if (pendingKeys.length === 0) return index;

    const pipeline = this.redis.pipeline();
    for (const key of pendingKeys) pipeline.hgetall(key);
    const results = await pipeline.exec();
    if (!results) return index;

    for (const [error, data] of results) {
      if (error) throw error;
      const parsed = DiscoveryPendingRecordSchema.safeParse(data);
      if (!parsed.success) continue;
      const record = parsed.data;
      for (const mac of [record.mac, record.ipmi_mac]) {
        if (mac) index.byMac.set(bareMac(mac), record);
      }
      for (const ip of [record.ipmi_ip, record.ip]) {
        const host = ip === undefined ? '' : normalizeDiscoveryIp(ip);
        if (host) index.byIp.set(host, record);
      }
    }
    return index;
  }

  /** The record that names one of the MACs, else the one that names the BMC address. */
  findFor(
    index: DiscoveryPendingIndex,
    target: { bmcIp?: string | null; macs?: readonly string[] },
  ): DiscoveryPendingRecord | null {
    for (const mac of target.macs ?? []) {
      const record = index.byMac.get(bareMac(mac));
      if (record) return record;
    }
    const host = target.bmcIp ? normalizeDiscoveryIp(target.bmcIp) : '';
    return (host ? index.byIp.get(host) : undefined) ?? null;
  }

  /** Fills the scanned devices in place; a Redis failure marks every device unavailable so it never reads as not enriched. */
  async enrich(devices: ScannedDevice[], zoneId: string): Promise<void> {
    let index: DiscoveryPendingIndex;
    try {
      index = await this.readIndex(zoneId);
    } catch (error) {
      this.logger.warn(`Failed to enrich devices with Redis pending data: ${getErrorMessage(error)}`);
      for (const device of devices) device.enrichmentRead = 'unavailable';
      return;
    }

    for (const device of devices) {
      device.enrichmentRead = 'ok';
      const record = this.findFor(index, { bmcIp: device.bmcIp, macs: device.bmcMac ? [device.bmcMac] : [] });
      if (!record) continue;

      device.nicMac = record.mac ?? '';
      device.nicIp = record.ip ?? '';
      device.serial = record.serial || record.board_serial || record.chassis_serial || '';
      device.boardSerial = record.board_serial ?? '';
      device.chassisSerial = record.chassis_serial ?? '';
      device.manufacturer = record.manufacturer ?? '';
      device.enriched = true;

      if (!device.bmcMac && record.ipmi_mac) {
        device.bmcMac = record.ipmi_mac;
      }
    }
  }
}
