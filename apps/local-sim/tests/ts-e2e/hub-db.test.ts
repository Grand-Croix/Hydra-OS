// Proves the BMC-ip device join reads only live rows. HubDB.fromEnv builds a lazy client against an
// unreachable DSN, and $queryRaw is spied so no database is needed.
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HubDB } from './hub-db';

describe('HubDB', () => {
  const prev = process.env.HUB_DATABASE_URL;

  afterEach(() => {
    vi.restoreAllMocks();
    if (prev === undefined) delete process.env.HUB_DATABASE_URL;
    else process.env.HUB_DATABASE_URL = prev;
  });

  it('getDeviceIdsByBmcIps scopes out soft-deleted devices, interfaces and addresses', async () => {
    process.env.HUB_DATABASE_URL = 'postgresql://nobody:nothing@127.0.0.1:1/none';
    const db = HubDB.fromEnv();
    const spy = vi.spyOn(db.prisma, '$queryRaw').mockResolvedValue([]);

    await db.getDeviceIdsByBmcIps(['192.168.105.10']);

    const strings = spy.mock.calls[0]?.[0];
    expect(Array.isArray(strings)).toBe(true);
    const sql = Array.isArray(strings) ? strings.join('') : '';
    expect(sql).toContain('SELECT DISTINCT');
    expect(sql).toContain('d."deletedAt" IS NULL');
    expect(sql).toContain('ii."deletedAt" IS NULL');
    expect(sql).toContain('ipmi."deletedAt" IS NULL');
  });
});
