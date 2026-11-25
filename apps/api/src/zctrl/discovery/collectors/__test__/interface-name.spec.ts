import { describe, expect, it } from 'vitest';
import { buildInterfaceNameMap, interfaceNameResolver } from '../interface-name';

describe('buildInterfaceNameMap', () => {
  it('maps the kernel name and every altname of a NIC to its kernel name', () => {
    const map = buildInterfaceNameMap([{ ifname: 'ens2', altnames: ['enp0s2'] }]);

    expect(map.get('ens2')).toBe('ens2');
    expect(map.get('enp0s2')).toBe('ens2');
  });

  it('keeps the eth0 rename an older zone controller applied rather than adopting an altname', () => {
    const map = buildInterfaceNameMap([{ ifname: 'eth0', altnames: ['enp0s2', 'ens2'] }]);

    expect(map.get('eth0')).toBe('eth0');
    expect(map.get('enp0s2')).toBe('eth0');
    expect(map.get('ens2')).toBe('eth0');
  });

  it('maps a NIC udev already named to itself, whatever its altnames offer', () => {
    const map = buildInterfaceNameMap([{ ifname: 'enp34s0f1', altnames: ['ens1f1'] }]);

    expect(map.get('enp34s0f1')).toBe('enp34s0f1');
    expect(map.get('ens1f1')).toBe('enp34s0f1');
  });

  it('skips malformed entries and yields an empty map for a missing or malformed ip_a', () => {
    expect(buildInterfaceNameMap(undefined).size).toBe(0);
    expect(buildInterfaceNameMap({ not: 'an array' }).size).toBe(0);
    expect(buildInterfaceNameMap([null, { ifname: 'eth1', altnames: ['enp0s3'] }]).get('enp0s3')).toBe('eth1');
  });
});

describe('interfaceNameResolver', () => {
  it('returns the mapped name and leaves an unknown name untouched', () => {
    const resolve = interfaceNameResolver([{ ifname: 'ens2', altnames: ['enp0s2'] }]);

    expect(resolve('enp0s2')).toBe('ens2');
    expect(resolve('ib0')).toBe('ib0');
  });

  it('is the identity when the run carries no ip_a', () => {
    expect(interfaceNameResolver(undefined)('eth0')).toBe('eth0');
  });
});
