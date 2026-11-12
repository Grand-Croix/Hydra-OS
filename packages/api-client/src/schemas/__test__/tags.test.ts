import { describe, expect, it } from 'vitest';
import {
  ObjectTagsResponseSchema,
  ReplaceObjectTagsRequestSchema,
  TagAssignmentInputSchema,
  TagAssignmentListQuerySchema,
  TagAssignmentSchema,
  TagCountsSchema,
  TagIdFilterSchema,
  TagListQuerySchema,
  TagWithCountsSchema,
  TaggedObjectSchema,
  type TagCounts,
} from '../tags';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

describe('TagIdFilterSchema', () => {
  it('normalizes a single id and a repeated id to a list, and stays absent when omitted', () => {
    expect(TagIdFilterSchema.parse(A)).toEqual([A]);
    expect(TagIdFilterSchema.parse([A, B])).toEqual([A, B]);
    expect(TagIdFilterSchema.parse(undefined)).toBeUndefined();
  });

  it('rejects non-uuid ids', () => {
    expect(TagIdFilterSchema.safeParse('cabling-red').success).toBe(false);
  });

  it('caps the list at 20 tags so one request cannot fan out into a huge IN list', () => {
    const ids = Array.from({ length: 21 }, (_, i) => `${String(i).padStart(8, '0')}-1111-4111-8111-111111111111`);
    expect(TagIdFilterSchema.safeParse(ids.slice(0, 20)).success).toBe(true);
    expect(TagIdFilterSchema.safeParse(ids).success).toBe(false);
  });
});

describe('TagWithCountsSchema', () => {
  it('accepts counts keyed by object type and rejects unknown object types', () => {
    const tag = {
      id: A,
      name: 'Cabling Red',
      slug: 'cabling-red',
      color: 'f44336',
      description: null,
      organizationId: null,
      createdAt: '2026-09-23T00:00:00.000Z',
      updatedAt: '2026-09-23T00:00:00.000Z',
    };
    expect(
      TagWithCountsSchema.safeParse({ ...tag, counts: { total: 3, byObjectType: { INTERFACE: 3 } } }).success,
    ).toBe(true);
    expect(TagWithCountsSchema.safeParse({ ...tag, counts: { total: 1, byObjectType: { SITE: 1 } } }).success).toBe(
      false,
    );
  });

  it('types absent object types as undefined instead of promising a count for every kind', () => {
    const counts: TagCounts = TagCountsSchema.parse({ total: 3, byObjectType: { INTERFACE: 3 } });
    const device: number | undefined = counts.byObjectType.DEVICE;

    expect(device).toBeUndefined();
    expect(counts.byObjectType.INTERFACE).toBe(3);
  });
});

describe('TagAssignmentInputSchema', () => {
  it('accepts a known object type with a uuid object id', () => {
    expect(TagAssignmentInputSchema.safeParse({ objectType: 'INTERFACE', objectId: A }).success).toBe(true);
  });

  it('rejects an unknown object type and a non-uuid object id', () => {
    expect(TagAssignmentInputSchema.safeParse({ objectType: 'SITE', objectId: A }).success).toBe(false);
    expect(TagAssignmentInputSchema.safeParse({ objectType: 'INTERFACE', objectId: 'swp1' }).success).toBe(false);
  });
});

describe('TagAssignmentSchema', () => {
  it('requires the tag id on top of the assignment input', () => {
    expect(TagAssignmentSchema.safeParse({ tagId: B, objectType: 'DEVICE', objectId: A }).success).toBe(true);
    expect(TagAssignmentSchema.safeParse({ objectType: 'DEVICE', objectId: A }).success).toBe(false);
  });
});

describe('TaggedObjectSchema', () => {
  const prefix = { objectType: 'PREFIX', objectId: A, name: '10.0.0.0/24', device: null, zone: { id: B, name: 'lab' } };

  it('requires the resolved display name', () => {
    expect(TaggedObjectSchema.safeParse(prefix).success).toBe(true);
    expect(TaggedObjectSchema.safeParse({ ...prefix, name: undefined }).success).toBe(false);
  });

  it('fills an omitted device and zone context with null', () => {
    expect(TaggedObjectSchema.parse({ objectType: 'PREFIX', objectId: A, name: '10.0.0.0/24' })).toEqual({
      objectType: 'PREFIX',
      objectId: A,
      name: '10.0.0.0/24',
      device: null,
      zone: null,
    });
  });

  it('accepts a device context with a known role and rejects an unknown role', () => {
    const iface = { objectType: 'INTERFACE', objectId: A, name: 'swp1', zone: null };
    expect(TaggedObjectSchema.safeParse({ ...iface, device: { id: B, name: 'leaf-01', role: 'Switch' } }).success).toBe(
      true,
    );
    expect(TaggedObjectSchema.safeParse({ ...iface, device: { id: B, name: 'leaf-01', role: null } }).success).toBe(
      true,
    );
    expect(TaggedObjectSchema.safeParse({ ...iface, device: { id: B, name: 'leaf-01', role: 'Pdu' } }).success).toBe(
      false,
    );
  });
});

describe('TagListQuerySchema', () => {
  it('coerces paging, caps the page size, and keeps the object type filter', () => {
    expect(TagListQuerySchema.parse({ page: '2', pageSize: '50', objectType: 'INTERFACE', search: 'red' })).toEqual({
      page: 2,
      pageSize: 50,
      objectType: 'INTERFACE',
      search: 'red',
    });
    expect(TagListQuerySchema.safeParse({ pageSize: 500 }).success).toBe(false);
    expect(TagListQuerySchema.safeParse({ objectType: 'SITE' }).success).toBe(false);
  });
});

describe('ObjectTagsResponseSchema', () => {
  it('carries assigned and available tag summaries', () => {
    const tag = { id: A, name: 'oob', slug: 'oob', color: null, organizationId: null };
    expect(ObjectTagsResponseSchema.safeParse({ assigned: [tag], available: [tag, { ...tag, id: B }] }).success).toBe(
      true,
    );
    expect(ObjectTagsResponseSchema.safeParse({ assigned: [tag] }).success).toBe(false);
    expect(
      ObjectTagsResponseSchema.safeParse({
        assigned: [{ id: A, name: 'oob', slug: 'oob', color: null }],
        available: [],
      }).success,
    ).toBe(false);
  });
});

describe('ReplaceObjectTagsRequestSchema', () => {
  it('accepts a uuid list, including an empty one, and rejects non-uuids', () => {
    expect(ReplaceObjectTagsRequestSchema.safeParse({ tagIds: [] }).success).toBe(true);
    expect(ReplaceObjectTagsRequestSchema.safeParse({ tagIds: [A, B] }).success).toBe(true);
    expect(ReplaceObjectTagsRequestSchema.safeParse({ tagIds: ['oob'] }).success).toBe(false);
  });

  it('caps the list at 100 tags', () => {
    const hundred = Array.from({ length: 100 }, (_, i) => `${String(i).padStart(8, '0')}-1111-4111-8111-111111111111`);
    expect(ReplaceObjectTagsRequestSchema.safeParse({ tagIds: hundred }).success).toBe(true);
    expect(ReplaceObjectTagsRequestSchema.safeParse({ tagIds: [...hundred, A] }).success).toBe(false);
  });
});

describe('TagAssignmentListQuerySchema', () => {
  it('keeps page and pageSize bounds and the optional object type', () => {
    expect(TagAssignmentListQuerySchema.parse({ page: '2', pageSize: '50', objectType: 'ZONE' })).toEqual({
      page: 2,
      pageSize: 50,
      objectType: 'ZONE',
    });
    expect(TagAssignmentListQuerySchema.safeParse({ page: 1, pageSize: 500 }).success).toBe(false);
    expect(TagAssignmentListQuerySchema.safeParse({ page: 1, sort: 'name:asc' }).success).toBe(true);
  });
});
