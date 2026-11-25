import { describe, expect, it } from 'vitest';

import { classifySwitchNos } from '../switch-nos';

const typed = (slug: string, model: string, manufacturer: string) => ({
  device_type: { slug, model, manufacturer: { name: manufacturer } },
});

describe('classifySwitchNos', () => {
  it.each([
    ['a Dell switch', typed('dell-z9332f', 'Z9332F-ON', 'Dell'), 'sonic'],
    ['an NVIDIA Q3400', typed('q3400', 'Q3400-RA', 'NVIDIA'), 'nvos'],
    ['an NVIDIA SN3800', typed('sn3800', 'SN3800', 'NVIDIA'), 'nvos'],
    ['a Mellanox SN2201', typed('sn2201', 'SN2201', 'Mellanox'), 'cumulus'],
    ['an NVIDIA SN5600', typed('sn5600', 'SN5600', 'NVIDIA'), 'cumulus'],
  ])('maps %s to the os DCC detects for it', (_label, data, nos) => {
    expect(classifySwitchNos(data)).toBe(nos);
  });

  it.each([
    ['a TP-Link switch', typed('tl-sg3428', 'TL-SG3428', 'TP-Link')],
    ['a device with no type', {}],
  ])('has no profile for %s, so it is pinged but not polled', (_label, data) => {
    expect(classifySwitchNos(data)).toBeNull();
  });
});
