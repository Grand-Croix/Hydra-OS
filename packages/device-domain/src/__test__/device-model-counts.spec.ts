import type { PrismaClient } from '@repo/database';
import { describe, expect, it, vi } from 'vitest';
import { deviceModelCountsByManufacturer } from '../device-model-counts';

describe('deviceModelCountsByManufacturer', () => {
  it('groups by manufacturer case-insensitively and folds differently cased rows into one count', async () => {
    const groupBy = vi.fn().mockResolvedValue([
      { manufacturer: 'Dell', _count: { _all: 3 } },
      { manufacturer: 'dell', _count: { _all: 1 } },
      { manufacturer: 'Supermicro', _count: { _all: 2 } },
    ]);

    const countFor = await deviceModelCountsByManufacturer(
      { deviceModel: { groupBy } } as unknown as Pick<PrismaClient, 'deviceModel'>,
      ['Dell', 'Supermicro', 'NVIDIA'],
    );

    expect(groupBy).toHaveBeenCalledWith({
      by: ['manufacturer'],
      where: { manufacturer: { in: ['Dell', 'Supermicro', 'NVIDIA'], mode: 'insensitive' } },
      _count: { _all: true },
    });
    expect(countFor('DELL')).toBe(4);
    expect(countFor('Supermicro')).toBe(2);
    expect(countFor('NVIDIA')).toBe(0);
  });

  it('skips the query for an empty name list', async () => {
    const groupBy = vi.fn();

    const countFor = await deviceModelCountsByManufacturer(
      { deviceModel: { groupBy } } as unknown as Pick<PrismaClient, 'deviceModel'>,
      [],
    );

    expect(countFor('Dell')).toBe(0);
    expect(groupBy).not.toHaveBeenCalled();
  });
});
