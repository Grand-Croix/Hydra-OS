import { describe, expect, it } from 'vitest';
import { CreateManufacturerRequestSchema, ManufacturerSchema, UpdateManufacturerRequestSchema } from '../manufacturers';

const A = '11111111-1111-4111-8111-111111111111';

const manufacturer = {
  id: A,
  name: 'Dell',
  slug: 'dell',
  description: null,
  deviceModelCount: 3,
  createdAt: '2026-09-23T00:00:00.000Z',
  updatedAt: '2026-09-23T00:00:00.000Z',
};

describe('ManufacturerSchema', () => {
  it('parses a list item, coerces dates and allows a null slug', () => {
    const parsed = ManufacturerSchema.parse({ ...manufacturer, slug: null });

    expect(parsed.createdAt).toBeInstanceOf(Date);
    expect(parsed.slug).toBeNull();
  });

  it('drops vendor contact data from the tenant read', () => {
    const parsed = ManufacturerSchema.parse({ ...manufacturer, contactCount: 1, contacts: [] });

    expect(parsed).not.toHaveProperty('contactCount');
    expect(parsed).not.toHaveProperty('contacts');
  });

  it('rejects negative counts', () => {
    expect(ManufacturerSchema.safeParse({ ...manufacturer, deviceModelCount: -1 }).success).toBe(false);
  });
});

describe('Create and update requests', () => {
  it('trims the name, rejects an empty one and accepts an omitted or null slug', () => {
    expect(CreateManufacturerRequestSchema.parse({ name: '  Dell ' })).toEqual({ name: 'Dell' });
    expect(CreateManufacturerRequestSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(UpdateManufacturerRequestSchema.parse({ slug: null })).toEqual({ slug: null });
  });
});
