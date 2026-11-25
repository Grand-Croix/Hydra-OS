import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resetApplicationConfigForTests } from '../../core/application.config';
import { NetplanToKernelParamsService, type ActiveZctrlIpsProvider } from '../netplan-to-kernel-params.service';
import { ZctrlIpResolutionService, type NetworkInterface } from '../zctrl-ip-resolution.service';
import {
  ACTIVE_ZCTRL_IPS_PROVIDER,
  NETPLAN_KERNEL_PARAMS_FACTORY,
  ZctrlNetworkModule,
  type NetplanKernelParamsFactory,
} from '../zctrl-network.module';

const MULTI_HOMED_NETPLAN = `
network:
  version: 2
  ethernets:
    eno1:
      addresses:
        - 10.20.0.50/24
`;

function multiHomedInterfaces(): NetworkInterface[] {
  return [
    {
      name: 'eth0',
      ip: '10.10.0.1',
      netmask: '255.255.255.0',
      prefix: 24,
      network: '10.10.0.0/24',
      isPrimary: true,
      interfaceType: 'physical',
    },
    {
      name: 'eth1',
      ip: '10.20.0.1',
      netmask: '255.255.255.0',
      prefix: 24,
      network: '10.20.0.0/24',
      isPrimary: false,
      interfaceType: 'physical',
    },
  ];
}

interface FactoryProvider {
  provide: unknown;
  useFactory?: (...args: unknown[]) => unknown;
  useValue?: unknown;
  inject?: unknown[];
}

function isFactoryProvider(value: unknown): value is FactoryProvider {
  return typeof value === 'object' && value !== null && 'provide' in value;
}

function findProvider(providers: ReadonlyArray<unknown>, token: unknown): FactoryProvider {
  for (const provider of providers) {
    if (isFactoryProvider(provider) && provider.provide === token) return provider;
  }
  throw new Error(`Provider not found for ${String(token)}`);
}

function resolveServiceFromModule(providers: ReadonlyArray<unknown>): ZctrlIpResolutionService {
  const fp = findProvider(providers, ZctrlIpResolutionService);
  if (typeof fp.useFactory === 'function') {
    const value = fp.useFactory();
    if (value instanceof ZctrlIpResolutionService) return value;
  }
  throw new Error('ZctrlIpResolutionService factory did not produce an instance');
}

describe('ZctrlNetworkModule wiring', () => {
  it('forRoot wires the concrete netplanAddressExtractor by default (no silent degradation)', async () => {
    const dynamic = ZctrlNetworkModule.forRoot({ resolution: { interfaceDiscovery: multiHomedInterfaces } });
    const service = resolveServiceFromModule(dynamic.providers ?? []);

    const result = await service.resolveZctrlIpForDevice(MULTI_HOMED_NETPLAN);

    expect(result).toEqual({ ip: '10.20.0.1', authoritative: true });
  });

  it('forRoot lets the composition root override the extractor for tests', async () => {
    const extract = vi.fn(() => ['10.20.0.99']);
    const dynamic = ZctrlNetworkModule.forRoot({
      resolution: { netplanAddressExtractor: { extract }, interfaceDiscovery: multiHomedInterfaces },
    });
    const service = resolveServiceFromModule(dynamic.providers ?? []);

    const result = await service.getZctrlIpForDevice(MULTI_HOMED_NETPLAN);

    expect(extract).toHaveBeenCalledWith(MULTI_HOMED_NETPLAN);
    expect(result).toBe('10.20.0.1');
  });
});

describe('ZctrlNetworkModule BRIDGE_URL override', () => {
  const originalZctrlUrl = process.env.BRIDGE_URL;

  beforeEach(() => {
    resetApplicationConfigForTests();
  });

  afterEach(() => {
    if (originalZctrlUrl === undefined) delete process.env.BRIDGE_URL;
    else process.env.BRIDGE_URL = originalZctrlUrl;
    resetApplicationConfigForTests();
  });

  it('threads BRIDGE_URL through forRoot default provider', async () => {
    process.env.BRIDGE_URL = 'https://operator-override.example';
    const hostnameResolver = vi.fn(() => '10.50.0.9');
    const dynamic = ZctrlNetworkModule.forRoot({
      resolution: { interfaceDiscovery: multiHomedInterfaces, hostnameResolver },
    });
    const service = resolveServiceFromModule(dynamic.providers ?? []);

    expect(await service.resolveZctrlIpForDevice(null)).toEqual({ ip: '10.50.0.9', authoritative: false });
    expect(await service.getZctrlIpForHostsFile()).toBe('10.50.0.9');
    expect(hostnameResolver).toHaveBeenCalledWith('operator-override.example');
  });

  it('uses an IP-literal BRIDGE_URL without hostname resolution', async () => {
    process.env.BRIDGE_URL = 'https://10.50.0.9';
    const hostnameResolver = vi.fn(() => '10.99.0.1');
    const dynamic = ZctrlNetworkModule.forRoot({
      resolution: { interfaceDiscovery: multiHomedInterfaces, hostnameResolver },
    });
    const service = resolveServiceFromModule(dynamic.providers ?? []);

    expect(await service.getZctrlIpForHostsFile()).toBe('10.50.0.9');
    expect(hostnameResolver).not.toHaveBeenCalled();
  });

  it('omits the short-circuit when BRIDGE_URL is unset (default)', async () => {
    delete process.env.BRIDGE_URL;
    const hostnameResolver = vi.fn(() => '10.50.0.9');
    const dynamic = ZctrlNetworkModule.forRoot({
      resolution: { interfaceDiscovery: multiHomedInterfaces, hostnameResolver },
    });
    const service = resolveServiceFromModule(dynamic.providers ?? []);

    expect(await service.resolveZctrlIpForDevice(null)).toEqual({ ip: '10.10.0.1', authoritative: false });
    expect(hostnameResolver).not.toHaveBeenCalled();
  });
});

describe('ZctrlNetworkModule NetplanToKernelParamsService wiring', () => {
  it('forRoot wires the default ActiveZctrlIpsProvider so the service no longer treats `activeZctrlIps` as empty', () => {
    const customProvider: ActiveZctrlIpsProvider = {
      getActiveZctrlIps: vi.fn(async () => ['10.0.0.1']),
    };
    const dynamic = ZctrlNetworkModule.forRoot({ activeZctrlIpsProvider: customProvider });
    const providers = dynamic.providers ?? [];
    const tokenProvider = findProvider(providers, ACTIVE_ZCTRL_IPS_PROVIDER);
    expect(tokenProvider.useValue).toBe(customProvider);
  });

  it('forRoot exposes a NETPLAN_KERNEL_PARAMS_FACTORY that bakes the active-ips provider into each per-jobId instance', async () => {
    const seen: string[] = [];
    const provider: ActiveZctrlIpsProvider = {
      getActiveZctrlIps: async (jobId) => {
        seen.push(jobId);
        return ['10.0.0.1'];
      },
    };
    const dynamic = ZctrlNetworkModule.forRoot({ activeZctrlIpsProvider: provider });
    const providers = dynamic.providers ?? [];
    const factoryProvider = findProvider(providers, NETPLAN_KERNEL_PARAMS_FACTORY);
    if (typeof factoryProvider.useFactory !== 'function') throw new Error('expected useFactory');

    const factory: NetplanKernelParamsFactory = (jobId: string) => {
      const result = factoryProvider.useFactory!(provider);
      if (typeof result !== 'function') throw new Error('factory did not return a callable');
      const built = result(jobId);
      if (!(built instanceof NetplanToKernelParamsService)) throw new Error('did not build service');
      return built;
    };

    const built = factory('job-42');
    const netplan =
      'network:\n  ethernets:\n    eth0:\n      addresses: [10.0.0.5/24]\n      dhcp4: false\n      routes:\n        - to: 0.0.0.0/0\n          via: 10.0.0.1\n  version: 2\n';
    const result = await built.convertNetplanToKernelParams(netplan, { hostname: 'h' });
    expect(result.find((p) => p.startsWith('ip='))).toContain('10.0.0.5');
    expect(seen).toContain('job-42');
  });
});
