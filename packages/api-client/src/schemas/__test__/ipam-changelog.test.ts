import { describe, expect, it } from 'vitest';
import { IpamChangelogEntrySchema, IpamChangelogQuerySchema } from '../ipam';

const entry = {
  id: '11111111-1111-4111-8111-111111111111',
  tableName: 'Prefix',
  pk: '22222222-2222-4222-8222-222222222222',
  action: 'update',
  actor: { id: '33333333-3333-4333-8333-333333333333', name: 'Ops' },
  actorType: 'UI',
  changes: { description: { before: 'old', after: 'new' } },
  before: { description: 'old' },
  after: { description: 'new' },
  createdAt: '2026-01-01T00:00:00.000Z',
};

describe('IpamChangelogQuerySchema', () => {
  it('pages one record of any audited table', () => {
    expect(IpamChangelogQuerySchema.parse({ tableName: 'Gateway', pk: entry.pk, pageSize: '10' })).toMatchObject({
      tableName: 'Gateway',
      page: 1,
      pageSize: 10,
    });
  });

  it('rejects tables outside the IPAM changelog', () => {
    expect(IpamChangelogQuerySchema.safeParse({ tableName: 'Device' }).success).toBe(false);
  });
});

describe('IpamChangelogEntrySchema', () => {
  it('reads an update with its actor and changed fields', () => {
    expect(IpamChangelogEntrySchema.parse(entry).createdAt).toEqual(new Date('2026-01-01T00:00:00.000Z'));
  });

  it('reads a system create with no actor and no before snapshot', () => {
    expect(
      IpamChangelogEntrySchema.safeParse({ ...entry, action: 'create', actor: null, actorType: 'SYSTEM', before: null })
        .success,
    ).toBe(true);
  });

  it('rejects an unknown action', () => {
    expect(IpamChangelogEntrySchema.safeParse({ ...entry, action: 'archive' }).success).toBe(false);
  });
});
