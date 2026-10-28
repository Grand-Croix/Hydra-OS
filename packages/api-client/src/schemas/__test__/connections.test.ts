import { describe, expect, it } from 'vitest';
import { ConnectionListQuerySchema, PowerConnectionListResponseSchema } from '../connections';

const A = '11111111-1111-1111-1111-111111111111';
const B = '22222222-2222-2222-2222-222222222222';

const end = (type: string, name: string) => ({
  port: { id: A, name, type },
  device: { id: B, name: `${name}-device`, role: 'PDU' },
  circuit: null,
  rack: { id: A, name: 'R1' },
  zone: { id: B, name: 'Lab' },
});

describe('PowerConnectionListResponseSchema', () => {
  const row = {
    id: A,
    cable: { id: A, label: 'PWR-1', status: 'CONNECTED' },
    powerPort: end('POWER_PORT', 'PSU1'),
    powerOutlet: end('POWER_OUTLET', 'Outlet 3'),
    feedSide: 'B',
  };
  const meta = { totalItems: 1, page: 1, pageSize: 50, totalPages: 1 };

  it('accepts a page of resolved power connections', () => {
    expect(PowerConnectionListResponseSchema.safeParse({ data: [row], meta }).success).toBe(true);
  });

  it('accepts a connection whose power port is gone and whose feed side is unknown', () => {
    const orphan = { ...row, powerPort: null, feedSide: null };
    expect(PowerConnectionListResponseSchema.safeParse({ data: [orphan], meta }).success).toBe(true);
  });

  it('rejects an end without its port kind', () => {
    const broken = { ...row, powerOutlet: { ...row.powerOutlet, port: { id: A, name: 'Outlet 3' } } };
    expect(PowerConnectionListResponseSchema.safeParse({ data: [broken], meta }).success).toBe(false);
  });
});

describe('ConnectionListQuerySchema', () => {
  it('accepts the scope filters with pagination and search', () => {
    const query = ConnectionListQuerySchema.parse({ page: '2', search: 'gpu', zoneId: A, rackId: B, deviceId: A });
    expect(query).toMatchObject({ page: 2, search: 'gpu', zoneId: A, rackId: B, deviceId: A });
  });

  it('rejects a non-uuid zone', () => {
    expect(ConnectionListQuerySchema.safeParse({ zoneId: 'lab' }).success).toBe(false);
  });
});
