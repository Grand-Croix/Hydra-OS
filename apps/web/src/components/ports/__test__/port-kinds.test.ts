import { describe, expect, it, vi } from 'vitest';

vi.mock('~/lib/api', () => ({ tsr: {} }));

import { CONSOLE_PORT_TYPE_OPTIONS, consolePortTypeLabel, portSpeedLabel } from '../port-kinds';

describe('consolePortTypeLabel', () => {
  it('spells connector types the way the hardware is labelled', () => {
    expect(consolePortTypeLabel('DE9')).toBe('DE-9');
    expect(consolePortTypeLabel('RJ45')).toBe('RJ-45');
    expect(consolePortTypeLabel('USB_MINI')).toBe('USB Mini');
    expect(consolePortTypeLabel('USB_MICRO')).toBe('USB Micro');
    expect(consolePortTypeLabel(null)).toBeNull();
  });

  it('offers every connector type to forms and filters', () => {
    expect(CONSOLE_PORT_TYPE_OPTIONS.map((option) => option.value)).toEqual([
      'DE9',
      'RJ45',
      'USB_A',
      'USB_C',
      'USB_MINI',
      'USB_MICRO',
      'OTHER',
    ]);
  });
});

describe('portSpeedLabel', () => {
  it('formats the baud rate in bps and leaves an unset speed empty', () => {
    expect(portSpeedLabel(115200)).toBe('115,200 bps');
    expect(portSpeedLabel(null)).toBeNull();
  });
});
