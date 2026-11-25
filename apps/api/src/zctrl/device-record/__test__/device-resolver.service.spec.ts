import { Test, type TestingModule } from '@nestjs/testing';
import { PrismaClient } from 'src/prisma/prisma.client';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { DeviceResolverService } from '../device-resolver.service';

const MAC_INPUT = 'AA-BB-CC-DD-EE-FF';
const NORMALIZED_MAC = 'aa:bb:cc:dd:ee:ff';
const SYSTEM_UUID = '550e8400-e29b-41d4-a716-446655440000';
const SERIAL = 'SN-100';
const NEW_DEVICE_ID = '550e8400-e29b-41d4-a716-446655440011';
const OLD_DEVICE_ID = '550e8400-e29b-41d4-a716-446655440022';

function makeRow(id: string) {
  return { id };
}

describe('DeviceResolverService', () => {
  let resolver: DeviceResolverService;
  let prisma: { device: { findMany: Mock; findUnique: Mock } };
  let mockLogger: { log: Mock; warn: Mock; error: Mock; debug: Mock; verbose: Mock; setContext: Mock };

  beforeEach(async () => {
    prisma = { device: { findMany: vi.fn(), findUnique: vi.fn() } };
    mockLogger = {
      log: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      debug: vi.fn(),
      verbose: vi.fn(),
      setContext: vi.fn().mockReturnThis(),
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DeviceResolverService,
        { provide: PrismaClient, useValue: prisma },
        { provide: `LoggerService${DeviceResolverService.name}`, useValue: mockLogger },
      ],
    }).compile();
    resolver = module.get(DeviceResolverService);
  });

  describe('mac match', () => {
    it('returns kind=pending when no row matches any identifier', async () => {
      prisma.device.findMany.mockResolvedValue([]);
      prisma.device.findUnique.mockResolvedValue(null);
      const result = await resolver.resolve({ mac: MAC_INPUT });
      expect(result).toEqual({ kind: 'pending' });
    });

    it('returns a known resolution with matchedOn=mac on a single hit', async () => {
      prisma.device.findMany.mockResolvedValueOnce([makeRow(NEW_DEVICE_ID)]);
      const result = await resolver.resolve({ mac: MAC_INPUT });
      expect(result.kind).toBe('known');
      if (result.kind !== 'known') throw new Error('expected known resolution');
      expect(result.device.id).toBe(NEW_DEVICE_ID);
      expect(result.matchedOn).toBe('mac');
      expect(mockLogger.warn).not.toHaveBeenCalled();
    });

    it('warns and returns the most-recently-created row on duplicate hits', async () => {
      prisma.device.findMany.mockResolvedValueOnce([makeRow(NEW_DEVICE_ID), makeRow(OLD_DEVICE_ID)]);
      const result = await resolver.resolve({ mac: MAC_INPUT });
      expect(result.kind).toBe('known');
      if (result.kind !== 'known') throw new Error('expected known resolution');
      expect(result.device.id).toBe(NEW_DEVICE_ID);
      expect(mockLogger.warn).toHaveBeenCalledTimes(1);
      const warning = mockLogger.warn.mock.calls[0][0] as string;
      expect(warning).toContain(`mac=${NORMALIZED_MAC}`);
    });

    it('normalizes inbound MAC to colon-form lowercase and matches interface MACs case-insensitively', async () => {
      prisma.device.findMany.mockResolvedValueOnce([]);
      await resolver.resolve({ mac: 'AA-BB-CC-DD-EE-FF' });
      const where = prisma.device.findMany.mock.calls[0][0].where;
      expect(where.AND[1]).toEqual({
        interfaces: { some: { macAddress: { equals: NORMALIZED_MAC, mode: 'insensitive' }, deletedAt: null } },
      });
    });

    it('filters soft-deleted rows and orders by createdAt desc', async () => {
      prisma.device.findMany.mockResolvedValueOnce([]);
      await resolver.resolve({ mac: MAC_INPUT });
      const call = prisma.device.findMany.mock.calls[0][0];
      expect(call.orderBy).toEqual({ createdAt: 'desc' });
      expect(call.take).toBe(2);
      expect(call.where.AND[0]).toEqual({ deletedAt: null });
    });
  });

  describe('uuid match', () => {
    it('matches systemUuid through the active-status filter', async () => {
      prisma.device.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([makeRow(NEW_DEVICE_ID)]);
      const result = await resolver.resolve({ mac: MAC_INPUT, system_uuid: SYSTEM_UUID });
      expect(result.kind).toBe('known');
      const uuidCall = prisma.device.findMany.mock.calls[1][0];
      expect(uuidCall.where.AND[0]).toEqual({ deletedAt: null });
      expect(uuidCall.where.AND[1]).toEqual({ systemUuid: { equals: SYSTEM_UUID, mode: 'insensitive' } });
    });

    it('resolves a DEPROVISIONING device by system_uuid (status is not excluded)', async () => {
      prisma.device.findMany.mockResolvedValue([makeRow(NEW_DEVICE_ID)]);
      const result = await resolver.resolve({ system_uuid: SYSTEM_UUID });
      expect(result.kind).toBe('known');
    });
  });

  describe('serial match', () => {
    it('falls through to serial when mac/ipmi/uuid all miss', async () => {
      prisma.device.findMany
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([makeRow(NEW_DEVICE_ID)]);

      const result = await resolver.resolve({
        mac: MAC_INPUT,
        ipmi_mac: '11:22:33:44:55:66',
        system_uuid: SYSTEM_UUID,
        serial: SERIAL,
      });
      expect(result.kind).toBe('known');
      if (result.kind !== 'known') throw new Error('expected known resolution');
      expect(result.matchedOn).toBe('serial');
    });

    it('queries systemSerial OR legacy serial case-insensitively behind the active filter', async () => {
      prisma.device.findMany.mockResolvedValueOnce([]);
      await resolver.resolve({ serial: SERIAL });
      const call = prisma.device.findMany.mock.calls[0][0];
      expect(call.where).toEqual({
        AND: [
          { deletedAt: null },
          {
            OR: [
              { systemSerial: { equals: SERIAL, mode: 'insensitive' } },
              { serial: { equals: SERIAL, mode: 'insensitive' } },
            ],
          },
        ],
      });
      expect(call.orderBy).toEqual({ createdAt: 'desc' });
      expect(call.take).toBe(2);
    });
  });

  describe('serial match against stored rows', () => {
    type StoredRow = {
      id: string;
      createdAt: Date;
      deletedAt: Date | null;
      systemSerial: string | null;
      serial: string | null;
      systemUuid: string | null;
      chassisSerial: string | null;
      baseboardSerial: string | null;
    };

    function isRecord(value: unknown): value is Record<string, unknown> {
      return typeof value === 'object' && value !== null && !Array.isArray(value);
    }

    function matches(row: StoredRow, where: unknown): boolean {
      if (!isRecord(where)) return true;
      const fields: Record<string, unknown> = row;
      return Object.entries(where).every(([key, condition]) => {
        if (key === 'AND') return Array.isArray(condition) && condition.every((c) => matches(row, c));
        if (key === 'OR') return Array.isArray(condition) && condition.some((c) => matches(row, c));
        if (key === 'interfaces') return false;
        if (condition === null) return fields[key] === null;
        if (isRecord(condition) && typeof condition.equals === 'string') {
          const stored = fields[key];
          return typeof stored === 'string' && stored.toLowerCase() === condition.equals.toLowerCase();
        }
        return false;
      });
    }

    function storeRows(rows: StoredRow[]) {
      prisma.device.findMany.mockImplementation(async (args: { where: unknown; take: number }) =>
        rows
          .filter((row) => matches(row, args.where))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(0, args.take)
          .map((row) => makeRow(row.id)),
      );
    }

    function storedRow(overrides: Partial<StoredRow>): StoredRow {
      return {
        id: NEW_DEVICE_ID,
        createdAt: new Date('2026-01-02T00:00:00Z'),
        deletedAt: null,
        systemSerial: null,
        serial: null,
        systemUuid: null,
        chassisSerial: null,
        baseboardSerial: null,
        ...overrides,
      };
    }

    it('resolves a freshly commissioned device that has only systemSerial', async () => {
      storeRows([storedRow({ systemSerial: SERIAL })]);
      const result = await resolver.resolve({ mac: MAC_INPUT, serial: SERIAL.toLowerCase() });
      expect(result).toEqual({ kind: 'known', device: makeRow(NEW_DEVICE_ID), matchedOn: 'serial' });
    });

    it('still resolves a device that has only the legacy serial', async () => {
      storeRows([storedRow({ serial: SERIAL })]);
      const result = await resolver.resolve({ mac: MAC_INPUT, serial: SERIAL });
      expect(result).toEqual({ kind: 'known', device: makeRow(NEW_DEVICE_ID), matchedOn: 'serial' });
    });

    it('does not resolve a soft-deleted device by systemSerial', async () => {
      storeRows([storedRow({ systemSerial: SERIAL, deletedAt: new Date('2026-01-03T00:00:00Z') })]);
      const result = await resolver.resolve({ serial: SERIAL });
      expect(result).toEqual({ kind: 'pending' });
    });

    it('warns and returns the newest row when systemSerial and legacy serial match different devices', async () => {
      storeRows([
        storedRow({ id: OLD_DEVICE_ID, serial: SERIAL, createdAt: new Date('2026-01-01T00:00:00Z') }),
        storedRow({ id: NEW_DEVICE_ID, systemSerial: SERIAL }),
      ]);
      const result = await resolver.resolve({ serial: SERIAL });
      expect(result).toEqual({ kind: 'known', device: makeRow(NEW_DEVICE_ID), matchedOn: 'serial' });
      expect(mockLogger.warn).toHaveBeenCalledTimes(1);
      expect(mockLogger.warn.mock.calls[0][0]).toContain(`serial=${SERIAL}`);
    });

    it('does not match a systemSerial against the chassis or board serial arms', async () => {
      storeRows([storedRow({ systemSerial: SERIAL })]);
      const result = await resolver.resolve({ chassis_serial: SERIAL, board_serial: SERIAL });
      expect(result).toEqual({ kind: 'pending' });
    });

    it('resolves by chassis and board serial columns unchanged', async () => {
      storeRows([storedRow({ chassisSerial: 'CH-1', baseboardSerial: 'BB-1' })]);
      expect(await resolver.resolve({ chassis_serial: 'ch-1' })).toEqual({
        kind: 'known',
        device: makeRow(NEW_DEVICE_ID),
        matchedOn: 'chassis_serial',
      });
      expect(await resolver.resolve({ board_serial: 'bb-1' })).toEqual({
        kind: 'known',
        device: makeRow(NEW_DEVICE_ID),
        matchedOn: 'board_serial',
      });
    });

    it('prefers system_uuid over serial when both match', async () => {
      storeRows([
        storedRow({ id: OLD_DEVICE_ID, systemUuid: SYSTEM_UUID, createdAt: new Date('2026-01-01T00:00:00Z') }),
        storedRow({ id: NEW_DEVICE_ID, systemSerial: SERIAL }),
      ]);
      const result = await resolver.resolve({ system_uuid: SYSTEM_UUID, serial: SERIAL });
      expect(result).toEqual({ kind: 'known', device: makeRow(OLD_DEVICE_ID), matchedOn: 'system_uuid' });
    });
  });

  describe('precedence', () => {
    it('mac wins over later identifiers', async () => {
      prisma.device.findMany.mockResolvedValueOnce([makeRow(NEW_DEVICE_ID)]);
      const result = await resolver.resolve({ mac: MAC_INPUT, serial: SERIAL });
      expect(result.kind).toBe('known');
      expect(prisma.device.findMany).toHaveBeenCalledTimes(1);
    });
  });

  describe('placeholder bypass', () => {
    const FILLER = 'To Be Filled By O.E.M.';

    it('never queries when every identifier is BIOS filler', async () => {
      const result = await resolver.resolve({
        mac: FILLER,
        ipmi_mac: '0123456789012345',
        system_uuid: FILLER,
        serial: FILLER,
        chassis_serial: 'Default string',
        board_serial: '00000000',
      });
      expect(result).toEqual({ kind: 'pending' });
      expect(prisma.device.findMany).not.toHaveBeenCalled();
    });

    it('falls through a filler serial to a real board serial', async () => {
      prisma.device.findMany.mockResolvedValueOnce([makeRow(NEW_DEVICE_ID)]);
      const result = await resolver.resolve({ serial: FILLER, board_serial: 'REAL-SN' });
      expect(result.kind).toBe('known');
      if (result.kind !== 'known') throw new Error('expected known resolution');
      expect(result.matchedOn).toBe('board_serial');
      expect(prisma.device.findMany).toHaveBeenCalledTimes(1);
    });

    it('falls through a filler mac and system uuid to a real serial', async () => {
      prisma.device.findMany.mockResolvedValueOnce([makeRow(NEW_DEVICE_ID)]);
      const result = await resolver.resolve({ mac: FILLER, system_uuid: 'Unknown', serial: SERIAL });
      expect(result.kind).toBe('known');
      if (result.kind !== 'known') throw new Error('expected known resolution');
      expect(result.matchedOn).toBe('serial');
    });

    it('still matches a real chassis serial when the system serial is filler', async () => {
      prisma.device.findMany.mockResolvedValueOnce([makeRow(OLD_DEVICE_ID)]);
      const result = await resolver.resolve({ serial: FILLER, chassis_serial: 'CH-REAL' });
      expect(result.kind).toBe('known');
      if (result.kind !== 'known') throw new Error('expected known resolution');
      expect(result.matchedOn).toBe('chassis_serial');
    });
  });
});
