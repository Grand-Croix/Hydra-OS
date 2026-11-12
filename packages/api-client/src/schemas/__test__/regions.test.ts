import { describe, expect, it } from 'vitest';
import {
  CreateRegionRequestSchema,
  DcimRegionSchema,
  GeoJsonMultiPolygonSchema,
  UpdateRegionRequestSchema,
} from '../regions';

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

  it.each([
    ['no polygons', []],
    ['a polygon with no rings', [[]]],
    [
      'a ring of three positions',
      [
        [
          [
            [-125, 24],
            [-66, 24],
            [-66, 49],
          ],
        ],
      ],
    ],
  ])('rejects a boundary with %s, which would render nothing on the map', (_label, coordinates) => {
    const result = CreateRegionRequestSchema.safeParse({ ...input, boundary: { type: 'MultiPolygon', coordinates } });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(expect.arrayContaining(['boundary', 'coordinates']));
  });

  it('accepts a ring of exactly four positions, the documented minimum', () => {
    const coordinates = [
      [
        [
          [-125, 24],
          [-66, 24],
          [-66, 49],
          [-125, 49],
        ],
      ],
    ];

    expect(
      CreateRegionRequestSchema.safeParse({ ...input, boundary: { type: 'MultiPolygon', coordinates } }).success,
    ).toBe(true);
  });
});

describe('GeoJsonMultiPolygonSchema', () => {
  it('still accepts an empty boundary so rows already wiped keep parsing on read', () => {
    expect(GeoJsonMultiPolygonSchema.safeParse({ type: 'MultiPolygon', coordinates: [] }).success).toBe(true);
    expect(DcimRegionSchema.safeParse({ ...region, boundary: { type: 'MultiPolygon', coordinates: [] } }).success).toBe(
      true,
    );
  });
});

describe('UpdateRegionRequestSchema', () => {
  it('accepts an empty patch', () => {
    expect(UpdateRegionRequestSchema.safeParse({}).success).toBe(true);
  });

  it('rejects an empty boundary, so a partial update cannot wipe the stored outline', () => {
    expect(UpdateRegionRequestSchema.safeParse({ boundary: { type: 'MultiPolygon', coordinates: [] } }).success).toBe(
      false,
    );
  });

  it('accepts a non-empty boundary', () => {
    expect(UpdateRegionRequestSchema.safeParse({ boundary }).success).toBe(true);
  });
});
