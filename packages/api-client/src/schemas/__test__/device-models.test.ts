import { describe, expect, it } from 'vitest';
import {
  CreateDeviceModelRequestSchema,
  DeviceModelDetailSchema,
  DeviceModelListQuerySchema,
  DeviceModelListResponseSchema,
  DeviceModelSchema,
  UpdateDeviceModelRequestSchema,
} from '../device-models';

const MODEL_ID = '11111111-1111-4111-8111-111111111111';
const MANUFACTURER_ID = '22222222-2222-4222-8222-222222222222';

const deviceModel = {
  id: MODEL_ID,
  manufacturer: { id: MANUFACTURER_ID, name: 'Dell' },
  model: 'PowerEdge R740',
  slug: 'dell-poweredge-r740',
  formFactor: '2U',
  description: null,
  isFullDepth: true,
  heightU: 2,
  maxPowerW: 750,
  airflow: null,
  deviceCount: 4,
  createdAt: '2026-10-15T00:00:00.000Z',
  updatedAt: '2026-10-15T00:00:00.000Z',
};

describe('DeviceModelSchema', () => {
  it('parses a read, nests the manufacturer and coerces dates', () => {
    const parsed = DeviceModelSchema.parse(deviceModel);

    expect(parsed.manufacturer).toEqual({ id: MANUFACTURER_ID, name: 'Dell' });
    expect(parsed.createdAt).toBeInstanceOf(Date);
    expect(parsed.updatedAt).toBeInstanceOf(Date);
  });

  it('rejects extra keys on the nested manufacturer', () => {
    const result = DeviceModelSchema.safeParse({
      ...deviceModel,
      manufacturer: { ...deviceModel.manufacturer, slug: 'dell' },
    });

    expect(result.success).toBe(false);
  });

  it('rejects a negative device count', () => {
    expect(DeviceModelSchema.safeParse({ ...deviceModel, deviceCount: -1 }).success).toBe(false);
  });
});

describe('DeviceModelDetailSchema', () => {
  it('carries per-role counts, including devices without a role', () => {
    const parsed = DeviceModelDetailSchema.parse({
      ...deviceModel,
      devicesByRole: [
        { role: 'Switch', count: 3 },
        { role: null, count: 1 },
      ],
    });

    expect(parsed.devicesByRole).toEqual([
      { role: 'Switch', count: 3 },
      { role: null, count: 1 },
    ]);
  });

  it('rejects an unknown role', () => {
    const result = DeviceModelDetailSchema.safeParse({
      ...deviceModel,
      devicesByRole: [{ role: 'Toaster', count: 1 }],
    });

    expect(result.success).toBe(false);
  });
});

describe('Create and update requests', () => {
  it('requires a manufacturer UUID and a non-blank, trimmed model', () => {
    expect(CreateDeviceModelRequestSchema.parse({ manufacturerId: MANUFACTURER_ID, model: '  R740 ' })).toEqual({
      manufacturerId: MANUFACTURER_ID,
      model: 'R740',
    });
    expect(CreateDeviceModelRequestSchema.safeParse({ manufacturerId: 'dell', model: 'R740' }).success).toBe(false);
    expect(CreateDeviceModelRequestSchema.safeParse({ manufacturerId: MANUFACTURER_ID, model: '   ' }).success).toBe(
      false,
    );
  });

  it('lets an update omit every field but still rejects a blank model', () => {
    expect(UpdateDeviceModelRequestSchema.parse({})).toEqual({});
    expect(UpdateDeviceModelRequestSchema.safeParse({ model: '' }).success).toBe(false);
  });

  it('accepts a 0U model and a null height or power draw', () => {
    const create = { manufacturerId: MANUFACTURER_ID, model: 'R740' };

    expect(CreateDeviceModelRequestSchema.parse({ ...create, heightU: 0, maxPowerW: 0 })).toMatchObject({
      heightU: 0,
      maxPowerW: 0,
    });
    expect(CreateDeviceModelRequestSchema.parse({ ...create, heightU: null, maxPowerW: null })).toMatchObject({
      heightU: null,
      maxPowerW: null,
    });
  });

  it('rejects a negative height or power draw', () => {
    const create = { manufacturerId: MANUFACTURER_ID, model: 'R740' };

    expect(CreateDeviceModelRequestSchema.safeParse({ ...create, heightU: -5 }).success).toBe(false);
    expect(CreateDeviceModelRequestSchema.safeParse({ ...create, maxPowerW: -100 }).success).toBe(false);
    expect(UpdateDeviceModelRequestSchema.safeParse({ heightU: -5 }).success).toBe(false);
    expect(UpdateDeviceModelRequestSchema.safeParse({ maxPowerW: -100 }).success).toBe(false);
  });

  it('accepts a known airflow or null and rejects an unknown one', () => {
    const create = { manufacturerId: MANUFACTURER_ID, model: 'R740' };

    expect(CreateDeviceModelRequestSchema.safeParse({ ...create, airflow: 'FrontToRear' }).success).toBe(true);
    expect(CreateDeviceModelRequestSchema.safeParse({ ...create, airflow: 'Diagonal' }).success).toBe(false);
    expect(UpdateDeviceModelRequestSchema.parse({ airflow: null })).toEqual({ airflow: null });
    expect(UpdateDeviceModelRequestSchema.safeParse({ airflow: 'Diagonal' }).success).toBe(false);
  });

  it('caps height at a rack-plausible 1000U and leaves power draw uncapped', () => {
    const create = { manufacturerId: MANUFACTURER_ID, model: 'R740' };

    expect(CreateDeviceModelRequestSchema.parse({ ...create, heightU: 1000 }).heightU).toBe(1000);
    expect(CreateDeviceModelRequestSchema.safeParse({ ...create, heightU: 1001 }).success).toBe(false);
    expect(UpdateDeviceModelRequestSchema.safeParse({ heightU: 1001 }).success).toBe(false);
    expect(CreateDeviceModelRequestSchema.parse({ ...create, maxPowerW: 250_000 }).maxPowerW).toBe(250_000);
  });
});

describe('List query and response', () => {
  it('filters by a manufacturer UUID only', () => {
    expect(DeviceModelListQuerySchema.safeParse({ manufacturerId: MANUFACTURER_ID }).success).toBe(true);
    expect(DeviceModelListQuerySchema.safeParse({ manufacturerId: 'dell' }).success).toBe(false);
  });

  it('wraps device models in a data and meta envelope', () => {
    const parsed = DeviceModelListResponseSchema.parse({
      data: [deviceModel],
      meta: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
    });

    expect(parsed.data[0]?.manufacturer.name).toBe('Dell');
    expect(parsed.meta.totalItems).toBe(1);
  });
});
