import type { ScannedDevice } from '@repo/api-client';
import { describe, expect, it, vi } from 'vitest';
import { DiscoveryPendingReader } from '../discovery-pending.reader';

const ZONE = '550e8400-e29b-41d4-a716-446655440000';

type Hash = Record<string, string>;

function setup(records: Hash[] | Error) {
  const keys = Array.isArray(records) ? records.map((_, i) => `${ZONE}:discovery:pending:mac-${i}`) : [];
  const redis = {
    scan: vi.fn(async () => {
      if (records instanceof Error) throw records;
      return ['0', keys] as [string, string[]];
    }),
    pipeline: vi.fn(() => ({
      hgetall: vi.fn(),
      exec: vi.fn(async () => (Array.isArray(records) ? records.map((record) => [null, record]) : [])),
    })),
  };
  const logger = { warn: vi.fn() };
  return { reader: new DiscoveryPendingReader(redis as never, logger), redis, logger };
}

const scanned = (over: Partial<ScannedDevice> = {}): ScannedDevice => ({
  id: null,
  bmcMac: 'AA:BB:CC:DD:EE:01',
  bmcIp: '10.0.0.10',
  nicMac: '',
  nicIp: '',
  hasIpmi: true,
  hasRedfish: false,
  serial: '',
  boardSerial: '',
  chassisSerial: '',
  manufacturer: '',
  enriched: false,
  enrichmentRead: 'unavailable',
  commissioningStatus: 'Detected',
  ...over,
});

const record: Hash = {
  mac: '3c:ec:ef:1a:2b:3c',
  ip: '10.0.1.5/24',
  ipmi_mac: 'aa-bb-cc-dd-ee-01',
  ipmi_ip: '10.0.0.10',
  serial: 'SN-1',
  board_serial: 'BS-1',
  chassis_serial: 'CS-1',
  manufacturer: 'Supermicro',
};

describe('DiscoveryPendingReader.readIndex', () => {
  it('indexes each record by its bare MACs and its stripped hosts', async () => {
    const { reader, redis } = setup([record]);
    const index = await reader.readIndex(ZONE);
    expect(redis.scan).toHaveBeenCalledWith('0', 'MATCH', `${ZONE}:discovery:pending:*`, 'COUNT', expect.any(Number));
    expect([...index.byMac.keys()]).toEqual(['3CECEF1A2B3C', 'AABBCCDDEE01']);
    expect([...index.byIp.keys()]).toEqual(['10.0.0.10', '10.0.1.5']);
  });

  it('answers an empty index for a zone with no pending record', async () => {
    const { reader, redis } = setup([]);
    const index = await reader.readIndex(ZONE);
    expect(index.byMac.size).toBe(0);
    expect(redis.pipeline).not.toHaveBeenCalled();
  });

  it('throws when redis cannot be read', async () => {
    const { reader } = setup(new Error('ECONNREFUSED'));
    await expect(reader.readIndex(ZONE)).rejects.toThrow('ECONNREFUSED');
  });
});

describe('DiscoveryPendingReader.findFor', () => {
  it('prefers the record a MAC names over the one the BMC address names', async () => {
    const other: Hash = { mac: '3c:ec:ef:00:00:01', ipmi_ip: '10.0.0.11' };
    const { reader } = setup([record, other]);
    const index = await reader.readIndex(ZONE);
    expect(reader.findFor(index, { bmcIp: '10.0.0.11/24', macs: ['3C-EC-EF-1A-2B-3C'] })?.mac).toBe(
      '3c:ec:ef:1a:2b:3c',
    );
    expect(reader.findFor(index, { bmcIp: '10.0.0.11/24', macs: ['00:00:00:00:00:00'] })?.mac).toBe(
      '3c:ec:ef:00:00:01',
    );
    expect(reader.findFor(index, { bmcIp: '10.9.9.9', macs: ['00:00:00:00:00:00'] })).toBeNull();
  });
});

describe('DiscoveryPendingReader.enrich', () => {
  it('fills the device from the record its BMC MAC names and reports the read as ok', async () => {
    const { reader } = setup([record]);
    const device = scanned();
    await reader.enrich([device], ZONE);
    expect(device).toMatchObject({
      nicMac: '3c:ec:ef:1a:2b:3c',
      nicIp: '10.0.1.5/24',
      serial: 'SN-1',
      boardSerial: 'BS-1',
      chassisSerial: 'CS-1',
      manufacturer: 'Supermicro',
      enriched: true,
      enrichmentRead: 'ok',
    });
  });

  it('matches a MAC-less scan row by its BMC address and back-fills the BMC MAC', async () => {
    const { reader } = setup([record]);
    const device = scanned({ bmcMac: '' });
    await reader.enrich([device], ZONE);
    expect(device.enriched).toBe(true);
    expect(device.bmcMac).toBe('aa-bb-cc-dd-ee-01');
  });

  it('leaves an unmatched device not enriched but read', async () => {
    const { reader } = setup([record]);
    const device = scanned({ bmcMac: 'FF:FF:FF:FF:FF:FF', bmcIp: '10.9.9.9' });
    await reader.enrich([device], ZONE);
    expect(device).toMatchObject({ enriched: false, enrichmentRead: 'ok', nicMac: '' });
  });

  it('marks every device unavailable and warns when redis cannot be read', async () => {
    const { reader, logger } = setup(new Error('ECONNREFUSED'));
    const devices = [scanned(), scanned({ bmcMac: 'AA:BB:CC:DD:EE:02' })];
    await reader.enrich(devices, ZONE);
    expect(devices.map((d) => d.enrichmentRead)).toEqual(['unavailable', 'unavailable']);
    expect(devices.every((d) => !d.enriched)).toBe(true);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('ECONNREFUSED'));
  });
});
