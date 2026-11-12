import { ZoneAddressInputSchema } from '@repo/api-client';
import { TIMEZONE_OPTIONS } from '@repo/ui/form/form-timezone-select';
import { describe, expect, it } from 'vitest';

describe('zone timezone dropdown', () => {
  it('offers only timezones the zone address schema accepts', () => {
    const rejected = TIMEZONE_OPTIONS.map((option) => option.value).filter(
      (timezone) => !ZoneAddressInputSchema.shape.timezone.safeParse(timezone).success,
    );
    expect(rejected).toEqual([]);
  });
});
