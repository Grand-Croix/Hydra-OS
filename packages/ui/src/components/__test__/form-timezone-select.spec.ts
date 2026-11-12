import { describe, expect, it } from 'vitest';
import { TIMEZONE_OPTIONS } from '../form/form-timezone-select';

describe('TIMEZONE_OPTIONS', () => {
  it.each(['UTC', 'Etc/UTC', 'GMT', 'Etc/GMT'])('offers the UTC/GMT id %s that Intl does not list', (tz) => {
    expect(TIMEZONE_OPTIONS.filter((option) => option.value === tz)).toHaveLength(1);
  });
});
