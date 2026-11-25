import { describe, expect, it } from 'vitest';
import { interfaceExtraFormValues, interfaceExtraUpdateBody, interfaceLinkOptions } from '../interface-form';

describe('interfaceExtraUpdateBody', () => {
  const initial = interfaceExtraFormValues({ guid: 'g-1', lagId: 'bond-1', lldpNeighborName: 'sw-1' });

  it('sends only the changed columns, clearing blanks with null and reading the max speed as a number', () => {
    const values = { ...initial, lagId: '', portState: 'ACTIVE', maxSpeedGbps: '400', guid: '  ' };

    expect(interfaceExtraUpdateBody(values, initial)).toEqual({
      lagId: null,
      guid: null,
      portState: 'ACTIVE',
      maxSpeedGbps: 400,
    });
  });

  it('sends nothing when no column changed', () => {
    expect(interfaceExtraUpdateBody({ ...initial, guid: ' g-1 ' }, initial)).toEqual({});
  });
});

describe('interfaceLinkOptions', () => {
  const siblings = [
    { id: 'eth0', name: 'eth0', type: 'ETHERNET_25G' },
    { id: 'bond0', name: 'bond0', type: 'BOND' },
  ];

  it('offers only bonds as LAGs, never the interface itself, and keeps the current links listed', () => {
    const options = interfaceLinkOptions(siblings, { id: 'eth0', parent: { id: 'gone', name: 'eth9' } });

    expect(options.lagOptions).toEqual([{ value: 'bond0', label: 'bond0' }]);
    expect(options.parentOptions).toEqual([
      { value: 'gone', label: 'eth9' },
      { value: 'bond0', label: 'bond0' },
    ]);
  });
});
