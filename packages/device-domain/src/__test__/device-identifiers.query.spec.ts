import type { Prisma, PrismaClient } from '@repo/database';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  findTakenDeviceIdentifier,
  lockDeviceIdentifiers,
  takenDeviceIdentifierMessage,
} from '../device-identifiers.query';

describe('findTakenDeviceIdentifier', () => {
  const findFirst = vi.fn();
  const prisma = { device: { findFirst } } as unknown as Pick<PrismaClient, 'device'>;

  beforeEach(() => vi.resetAllMocks());

  it('skips the query when no identifier is set', async () => {
    expect(await findTakenDeviceIdentifier(prisma, { systemSerial: null, assetTag: undefined })).toBeNull();
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('searches live devices other than the one being edited', async () => {
    findFirst.mockResolvedValue(null);

    expect(await findTakenDeviceIdentifier(prisma, { systemSerial: 'SN-1', assetTag: 'AT-1' }, 'dev-1')).toBeNull();
    expect(findFirst).toHaveBeenCalledWith({
      where: { deletedAt: null, id: { not: 'dev-1' }, OR: [{ systemSerial: 'SN-1' }, { assetTag: 'AT-1' }] },
      select: { systemSerial: true, chassisSerial: true, assetTag: true },
    });
  });

  it('names the identifier the other device holds', async () => {
    findFirst.mockResolvedValue({ systemSerial: 'SN-2', chassisSerial: 'CH-1', assetTag: null });

    expect(await findTakenDeviceIdentifier(prisma, { systemSerial: 'SN-1', chassisSerial: 'CH-1' })).toBe(
      'chassisSerial',
    );
    expect(takenDeviceIdentifierMessage('chassisSerial')).toBe('Another device already has this chassis serial');
  });

  it('names the asset tag when the other device matches neither serial', async () => {
    findFirst.mockResolvedValue({ systemSerial: 'SN-2', chassisSerial: null, assetTag: 'AT-1' });

    expect(await findTakenDeviceIdentifier(prisma, { systemSerial: 'SN-1', assetTag: 'AT-1' })).toBe('assetTag');
    expect(takenDeviceIdentifierMessage('assetTag')).toBe('Another device already has this asset tag');
  });
});

describe('lockDeviceIdentifiers', () => {
  it('locks each set identifier once, in a stable order', async () => {
    const $executeRaw = vi.fn().mockResolvedValue(1);
    const tx = { $executeRaw } as unknown as Prisma.TransactionClient;

    await lockDeviceIdentifiers(tx, { systemSerial: 'SN-1', chassisSerial: null, assetTag: 'AT-1' });

    expect($executeRaw.mock.calls.map((call) => call.slice(1))).toEqual([
      ['device-identifier:assetTag:AT-1'],
      ['device-identifier:systemSerial:SN-1'],
    ]);
  });
});
