import { describe, expect, it, vi } from 'vitest';

import { LedgerRepository } from '../netbird-ledger.repository';

const ZONE_A = '11111111-1111-4111-8111-111111111111';
const ZONE_B = '22222222-2222-4222-8222-222222222222';

function makeRepository(rows: unknown[]) {
  const db = { $queryRawUnsafe: vi.fn().mockResolvedValue(rows), $executeRawUnsafe: vi.fn() };
  return { repository: new LedgerRepository(db), db };
}

describe('LedgerRepository.listByKind', () => {
  it('lists the rows of one kind across every zone, with the kind as its parameter', async () => {
    const row = {
      id: '33333333-3333-4333-8333-333333333333',
      zoneId: ZONE_A,
      kind: 'zoneGroup',
      externalId: 'g-zone-a',
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-02T00:00:00Z',
    };
    const { repository, db } = makeRepository([row]);

    await expect(repository.listByKind('zoneGroup')).resolves.toEqual([
      {
        ...row,
        createdAt: new Date('2026-11-01T00:00:00Z'),
        updatedAt: new Date('2026-11-02T00:00:00Z'),
      },
    ]);

    expect(db.$queryRawUnsafe).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('WHERE kind = $1'), 'zoneGroup');
  });

  it('rejects a row of a kind the ledger does not know', async () => {
    const { repository } = makeRepository([
      {
        id: '33333333-3333-4333-8333-333333333333',
        zoneId: ZONE_A,
        kind: 'unknown',
        externalId: 'x',
        createdAt: '2026-11-01T00:00:00Z',
        updatedAt: '2026-11-01T00:00:00Z',
      },
    ]);

    await expect(repository.listByKind('zoneGroup')).rejects.toThrow();
  });
});

describe('LedgerRepository.listZoneIds', () => {
  it('lists each zone that holds a row of one of the kinds once, with the kinds as one array parameter', async () => {
    const { repository, db } = makeRepository([{ zoneId: ZONE_A }, { zoneId: ZONE_B }]);

    await expect(repository.listZoneIds(['zoneGroup', 'network'])).resolves.toEqual([ZONE_A, ZONE_B]);

    expect(db.$queryRawUnsafe).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('SELECT DISTINCT zone_id'), [
      'zoneGroup',
      'network',
    ]);
    expect(db.$queryRawUnsafe.mock.calls[0]?.[0]).toContain('kind = ANY($1::text[])');
  });

  it('rejects a row whose zone id is not a uuid', async () => {
    const { repository } = makeRepository([{ zoneId: 'not-a-uuid' }]);

    await expect(repository.listZoneIds(['zoneGroup'])).rejects.toThrow();
  });
});
