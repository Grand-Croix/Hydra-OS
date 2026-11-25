// The hub and the zone controller share this event shape; stream fields are strings, so the ids travel comma-joined.
import { describe, expect, it } from 'vitest';

import { telegrafDevicesChangedEventSchema } from '../zone-telegraf-config';

describe('telegrafDevicesChangedEventSchema', () => {
  it('reads the device ids the hub joined into one stream field', () => {
    expect(telegrafDevicesChangedEventSchema.parse({ device_ids: 'a,b', written_at: '1' }).device_ids).toEqual([
      'a',
      'b',
    ]);
  });

  it('reads an empty field as no devices and rejects an event without one', () => {
    expect(telegrafDevicesChangedEventSchema.parse({ device_ids: '' }).device_ids).toEqual([]);
    expect(telegrafDevicesChangedEventSchema.safeParse({}).success).toBe(false);
  });
});
