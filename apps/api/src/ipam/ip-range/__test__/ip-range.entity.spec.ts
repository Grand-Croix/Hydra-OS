import { describe, expect, it } from 'vitest';
import { IpRangeEntity, type IpRangeState } from '../ip-range.entity';

function makeIpRange(overrides?: Partial<IpRangeState>): IpRangeState {
  return {
    id: '11111111-1111-1111-1111-111111111111',
    start: '10.0.0.10',
    end: '10.0.0.20',
    status: 'ACTIVE',
    purpose: 'pool',
    organizationId: '22222222-2222-2222-2222-222222222222',
    prefixId: '33333333-3333-3333-3333-333333333333',
    vrfId: null,
    zoneId: null,
    roleId: null,
    createdAt: new Date('2025-01-01T00:00:00.000Z'),
    updatedAt: new Date('2025-01-01T00:00:00.000Z'),
    deletedAt: null,
    ...overrides,
  };
}

describe('IpRangeEntity', () => {
  it('builds default create state', () => {
    const entity = IpRangeEntity.create(
      {
        prefixId: '33333333-3333-3333-3333-333333333333',
        start: '10.0.0.10',
        end: '10.0.0.20',
      },
      '44444444-4444-4444-4444-444444444444',
      '55555555-5555-5555-5555-555555555555',
      null,
    );

    expect(entity.state.status).toBe('ACTIVE');
    expect(entity.state.purpose).toBeNull();
    expect(entity.state.vrfId).toBe('55555555-5555-5555-5555-555555555555');
    expect(entity.shouldNormalizeBounds).toBe(true);
    expect(entity.shouldValidatePlacement).toBe(true);
  });

  it('tracks updates and validation flags', () => {
    const entity = IpRangeEntity.restore(makeIpRange());
    entity.applyUpdate({
      start: '10.0.0.30',
      purpose: null,
    });

    expect(entity.changes.start).toBe(true);
    expect(entity.changes.purpose).toBe(true);
    expect(entity.shouldNormalizeBounds).toBe(true);
    expect(entity.shouldValidatePlacement).toBe(true);
  });

  it('creates with the scoped zone and the requested role', () => {
    const entity = IpRangeEntity.create(
      {
        prefixId: '33333333-3333-3333-3333-333333333333',
        start: '10.0.0.10',
        end: '10.0.0.20',
        roleId: '66666666-6666-6666-6666-666666666666',
      },
      '44444444-4444-4444-4444-444444444444',
      null,
      '77777777-7777-7777-7777-777777777777',
    );

    expect(entity.state.zoneId).toBe('77777777-7777-7777-7777-777777777777');
    expect(entity.state.roleId).toBe('66666666-6666-6666-6666-666666666666');
  });

  it('tracks zone and role changes without revalidating placement', () => {
    const entity = IpRangeEntity.restore(makeIpRange({ roleId: '66666666-6666-6666-6666-666666666666' }));
    entity.applyUpdate({ zoneId: '77777777-7777-7777-7777-777777777777', roleId: null });

    expect(entity.changes.zoneId).toBe(true);
    expect(entity.changes.roleId).toBe(true);
    expect(entity.state.roleId).toBeNull();
    expect(entity.shouldValidatePlacement).toBe(false);
  });

  it('archives restored entity', () => {
    const entity = IpRangeEntity.restore(makeIpRange());
    entity.archive();

    expect(entity.isArchived).toBe(true);
  });
  it('updates a copy, leaving the restored snapshot for the changelog before', () => {
    const before = makeIpRange();
    const snapshot = { ...before };
    const entity = IpRangeEntity.restore(before);

    entity.applyUpdate({ purpose: 'after' });

    expect(before).toEqual(snapshot);
    expect(entity.state.purpose).toBe('after');
  });
});
