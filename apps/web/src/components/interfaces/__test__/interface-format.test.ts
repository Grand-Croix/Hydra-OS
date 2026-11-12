import { describe, expect, it } from 'vitest';
import { interfaceTypeLabel, isConnected } from '../interface-format';

describe('interfaceTypeLabel', () => {
  it('names the speed class the way the DC team reads it', () => {
    expect(interfaceTypeLabel('ETHERNET_400G')).toBe('400G');
    expect(interfaceTypeLabel('ETHERNET_1G')).toBe('1G');
    expect(interfaceTypeLabel('INFINIBAND_NDR')).toBe('IB NDR');
    expect(interfaceTypeLabel('IPMI_BMC')).toBe('BMC');
    expect(interfaceTypeLabel('BOND')).toBe('Bond');
    expect(interfaceTypeLabel(null)).toBeNull();
  });
});

describe('isConnected', () => {
  it('holds for an interface marked connected or with a far end', () => {
    expect(isConnected({ markConnected: true, connectedEndpoint: null })).toBe(true);
    expect(isConnected({ markConnected: false, connectedEndpoint: null })).toBe(false);
  });
});
