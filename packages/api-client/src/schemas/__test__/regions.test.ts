import { describe, expect, it } from 'vitest';
import { CreateRegionRequestSchema, DcimRegionSchema, UpdateRegionRequestSchema } from '../regions';

const A = '11111111-1111-4111-8111-111111111111';
const boundary = {
  type: 'MultiPolygon',
  coordinates: [
    [
      [
        [-125, 24],
        [-66, 24],
        [-66, 49],
        [-125, 49],
        [-125, 24],
      ],
    ],
  ],
};

const region = {
  id: A,
  name: 'North America',
  slug: 'north-america',
  description: null,
  color: '#3b82f6',
  centroidLat: 40,
  centroidLng: -100,
  priority: 100,
  boundary,
  zoneCount: 2,
  createdAt: '2026-09-23T00:00:00.000Z',
  updatedAt: '2026-09-23T00:00:00.000Z',
};

describe('DcimRegionSchema', () => {
  it('parses a region and coerces dates', () => {
    expect(DcimRegionSchema.parse(region).createdAt).toBeInstanceOf(Date);
  });

  it('rejects a negative zone count', () => {
    expect(DcimRegionSchema.safeParse({ ...region, zoneCount: -1 }).success).toBe(false);
  });
});

describe('CreateRegionRequestSchema', () => {
  const input = { name: 'North America', centroidLat: 40, centroidLng: -100, boundary };

  it('accepts the minimal geo payload', () => {
    expect(CreateRegionRequestSchema.safeParse(input).success).toBe(true);
  });

  it.each([
    ['slug', 'Not A Slug'],
    ['color', 'blue'],
    ['centroidLat', 91],
    ['centroidLng', -181],
    ['boundary', { type: 'Polygon', coordinates: [] }],
  ])('rejects an invalid %s', (field, value) => {
    expect(CreateRegionRequestSchema.safeParse({ ...input, [field]: value }).success).toBe(false);
  });
});

describe('UpdateRegionRequestSchema', () => {
  it('accepts an empty patch', () => {
    expect(UpdateRegionRequestSchema.safeParse({}).success).toBe(true);
  });
});
