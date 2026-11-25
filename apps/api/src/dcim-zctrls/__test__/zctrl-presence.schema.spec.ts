import { describe, expect, it } from 'vitest';
import { ZctrlPresenceInterfaceSchema } from '../zctrl-presence.schema';

describe('ZctrlPresenceInterfaceSchema', () => {
  it('accepts a payload without gateway', () => {
    const result = ZctrlPresenceInterfaceSchema.parse({
      iface: 'eth0',
      mac: 'aa:bb:cc:dd:ee:ff',
      subnet: '10.0.0.0/24',
      ip: '10.0.0.5',
    });

    expect(result).toEqual({
      iface: 'eth0',
      mac: 'aa:bb:cc:dd:ee:ff',
      subnet: '10.0.0.0/24',
      ip: '10.0.0.5',
    });
    expect(result.gateway).toBeUndefined();
  });

  it('accepts a payload with gateway', () => {
    const result = ZctrlPresenceInterfaceSchema.parse({
      iface: 'eth0',
      mac: 'aa:bb:cc:dd:ee:ff',
      subnet: '10.0.0.0/24',
      ip: '10.0.0.5',
      gateway: '10.0.0.1',
    });

    expect(result.gateway).toBe('10.0.0.1');
  });

  it('rejects a payload missing required fields', () => {
    expect(() => ZctrlPresenceInterfaceSchema.parse({ iface: 'eth0' })).toThrow();
  });

  it('strips unknown fields', () => {
    const result = ZctrlPresenceInterfaceSchema.parse({
      iface: 'eth0',
      mac: 'aa:bb:cc:dd:ee:ff',
      subnet: '10.0.0.0/24',
      ip: '10.0.0.5',
      extra: 'should-be-stripped',
    });

    expect(result).not.toHaveProperty('extra');
  });
});
