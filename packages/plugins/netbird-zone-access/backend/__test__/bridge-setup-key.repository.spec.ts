import { describe, expect, it, vi } from 'vitest';

import { ZctrlSetupKeyRepository } from '../bridge-setup-key.repository';

const ZONE = '11111111-1111-4111-8111-111111111111';
const ZCTRL = '55555555-5555-4555-8555-555555555555';

function makeRepository(rows: unknown[] = []) {
  const db = { $queryRawUnsafe: vi.fn().mockResolvedValue(rows), $executeRawUnsafe: vi.fn().mockResolvedValue(1) };
  return { repository: new ZctrlSetupKeyRepository(db), db };
}

describe('ZctrlSetupKeyRepository', () => {
  it('records the NetBird id of a key under its zone and zone controller, every value a bound parameter', async () => {
    const { repository, db } = makeRepository();

    await repository.insert(ZONE, ZCTRL, 'sk-1');

    expect(db.$executeRawUnsafe).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('INSERT INTO plugin_netbird_zone_access.bridge_setup_keys'),
      ZONE,
      ZCTRL,
      'sk-1',
    );
    expect(String(db.$executeRawUnsafe.mock.calls[0]?.[0])).not.toContain('sk-1');
  });

  it('lists only the keys of the same zone and zone controller recorded before the given key', async () => {
    const { repository, db } = makeRepository([{ zoneId: ZONE, bridgeId: ZCTRL, externalId: 'sk-0' }]);

    await expect(repository.listOlder(ZONE, ZCTRL, 'sk-1')).resolves.toEqual([
      { zoneId: ZONE, bridgeId: ZCTRL, externalId: 'sk-0' },
    ]);

    const sql = String(db.$queryRawUnsafe.mock.calls[0]?.[0]);
    expect(sql).toContain('zone_id = $1::uuid AND bridge_id = $2::uuid');
    expect(sql).toContain(
      'seq < (SELECT seq FROM plugin_netbird_zone_access.bridge_setup_keys WHERE external_id = $3)',
    );
    expect(db.$queryRawUnsafe.mock.calls[0]?.slice(1)).toEqual([ZONE, ZCTRL, 'sk-1']);
  });

  it('lists the keys of a zone and the zones that hold keys', async () => {
    const { repository, db } = makeRepository([{ zoneId: ZONE, bridgeId: ZCTRL, externalId: 'sk-1' }]);

    await expect(repository.listByZone(ZONE)).resolves.toEqual([{ zoneId: ZONE, bridgeId: ZCTRL, externalId: 'sk-1' }]);
    expect(db.$queryRawUnsafe).toHaveBeenLastCalledWith(expect.stringContaining('WHERE zone_id = $1::uuid'), ZONE);

    db.$queryRawUnsafe.mockResolvedValue([{ zoneId: ZONE }]);
    await expect(repository.listZoneIds()).resolves.toEqual([ZONE]);
  });

  it('deletes one key row by its NetBird id', async () => {
    const { repository, db } = makeRepository();

    await repository.delete('sk-1');

    expect(db.$executeRawUnsafe).toHaveBeenCalledExactlyOnceWith(
      'DELETE FROM plugin_netbird_zone_access.bridge_setup_keys WHERE external_id = $1',
      'sk-1',
    );
  });

  it('rejects a row with no zone controller id', async () => {
    const { repository } = makeRepository([{ zoneId: ZONE, externalId: 'sk-1' }]);

    await expect(repository.listByZone(ZONE)).rejects.toThrow();
  });
});
