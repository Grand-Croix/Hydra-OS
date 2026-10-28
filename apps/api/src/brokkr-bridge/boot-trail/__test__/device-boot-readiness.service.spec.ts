import { type DeviceBootTrail, EMPTY_BOOT_HANDOFF } from '@repo/api-client';
import { BaremetalRecord } from 'src/devices/baremetal.record';
import { buildFallbackDhcpYaml } from 'src/devices/netplan/netplan-builders';
import { derivePopulation, renderNetplanYaml } from 'src/devices/netplan/netplan-consolidated';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeviceBootReadinessService } from '../device-boot-readiness.service';

vi.mock('src/devices/netplan/netplan-consolidated', () => ({
  renderNetplanYaml: vi.fn(() => 'network:\n  ethernets:\n    eth0:\n      addresses: [10.0.1.5/24]\n  version: 2\n'),
  derivePopulation: vi.fn(() => 'flat'),
}));

const DEVICE = '22222222-2222-2222-2222-222222222222';
const ZONE = '11111111-1111-1111-1111-111111111111';
const PREFIX = '33333333-3333-3333-3333-333333333333';
const MAC = '3c:ec:ef:1a:2b:3c';

const trail = (over: Partial<DeviceBootTrail> = {}): DeviceBootTrail => ({
  deviceId: DEVICE,
  pxeMac: MAC,
  pxeInterface: 'eth0',
  pxeMacSource: 'address',
  candidateMacs: [],
  zoneId: ZONE,
  trail: {
    pxe: { outcome: 'offered', atMs: 1789560131000 },
    chainReached: true,
    chainAtMs: null,
    chainDeviceMismatch: false,
    readError: null,
    handoff: EMPTY_BOOT_HANDOFF,
  },
  bootExpected: { expected: false, since: null, reason: 'none' },
  readAt: '2026-09-16T12:00:00.000Z',
  ...over,
});

function setup(opts: {
  trail?: DeviceBootTrail;
  prefix?: { id: string; selection: 'containing' | 'primary' } | null;
  hubFindings?: Array<{ code: 'PXE-102' | 'PXE-104'; severity: 'error'; message: string }>;
  dhcpMode?: 'PROXY' | 'AUTHORITATIVE' | 'OFF' | null;
  bridges?: Array<Record<string, string>>;
  buildError?: Error;
  interfaces?: Array<{ name: string; macAddress: string | null; ipAddresses: Array<{ address: string }> }>;
}) {
  vi.spyOn(BaremetalRecord, 'findByDeviceIdOrThrow').mockResolvedValue({
    data: { id: DEVICE, name: 'gpu-node-07', interfaces: [] },
  } as unknown as BaremetalRecord);
  const bootTrail = { readForRecord: vi.fn().mockResolvedValue(opts.trail ?? trail()) };
  const prefixRepository = {
    findBootPrefixForDevice: vi
      .fn()
      .mockResolvedValue(opts.prefix === undefined ? { id: PREFIX, selection: 'containing' } : opts.prefix),
    getDhcpConfig: vi.fn().mockResolvedValue({ dhcpMode: opts.dhcpMode === undefined ? 'PROXY' : opts.dhcpMode }),
  };
  const prefixReadiness = { check: vi.fn().mockResolvedValue({ findings: opts.hubFindings ?? [] }) };
  const contextBuilder = {
    build: opts.buildError
      ? vi.fn().mockRejectedValue(opts.buildError)
      : vi.fn().mockResolvedValue({
          device: { id: DEVICE, interfaces: (opts.interfaces ?? []).map((i) => ({ ...i, type: 'ETHERNET_1G' })) },
        }),
  };
  const presence = opts.bridges ?? [
    {
      instance_id: 'bridge-a',
      registered_at: String(Date.now() / 1000),
      dhcp_standby_health: JSON.stringify({ is_leader: true, hydrated: true, answering: true, pxe_port_bound: true }),
    },
  ];
  const redis = {
    scan: vi.fn(async () => ['0', presence.map((_, i) => `${ZONE}:bridge:instance:${i}`)] as [string, string[]]),
    hgetall: vi.fn(async (key: string) => presence[Number(key.split(':').at(-1))] ?? {}),
  };
  const logger = { warn: vi.fn() };
  const service = new DeviceBootReadinessService(
    bootTrail,
    prefixRepository,
    prefixReadiness,
    contextBuilder,
    redis as never,
    logger,
  );
  return { service, prefixReadiness, prefixRepository, contextBuilder, logger };
}

describe('DeviceBootReadinessService.evaluate', () => {
  afterEach(() => vi.restoreAllMocks());

  it('merges hub prefix findings with the prefix id and tags the source', async () => {
    const { service, prefixReadiness } = setup({
      hubFindings: [{ code: 'PXE-104', severity: 'error', message: 'excluded' }],
    });
    const out = await service.evaluate(DEVICE);
    expect(prefixReadiness.check).toHaveBeenCalledWith(PREFIX, { mac: MAC, bmcAddress: undefined });
    expect(out.findings).toEqual([
      { code: 'PXE-104', severity: 'error', message: 'excluded', source: 'hub-prefix', prefixId: PREFIX },
    ]);
    expect(out.prefixSelection).toBe('containing');
    expect(out.evaluated).toEqual({ hubPrefix: true, bootTrail: true, bootedWithoutDhcp: false, gateway: true });
  });

  it('reports PXE-107 and hubPrefix false when no prefix is selected', async () => {
    const { service, prefixReadiness } = setup({ prefix: null });
    const out = await service.evaluate(DEVICE);
    expect(prefixReadiness.check).not.toHaveBeenCalled();
    expect(out.findings.map((f) => f.code)).toEqual(['PXE-107']);
    expect(out.evaluated.hubPrefix).toBe(false);
    expect(out.prefixSelection).toBe('none');
  });

  it('adds the trail finding when a boot is expected and the trail is silent', async () => {
    const { service } = setup({
      trail: trail({
        trail: {
          pxe: null,
          chainReached: false,
          chainAtMs: null,
          chainDeviceMismatch: false,
          readError: null,
          handoff: EMPTY_BOOT_HANDOFF,
        },
        bootExpected: { expected: true, since: '2026-09-16T11:00:00.000Z', reason: 'active-job' },
      }),
    });
    const out = await service.evaluate(DEVICE);
    expect(out.findings.map((f) => [f.code, f.source])).toEqual([['PXE-111', 'boot-trail']]);
  });

  it('reports one PXE-107 from the trail when the device has no data MAC', async () => {
    const { service, prefixReadiness } = setup({
      trail: trail({
        pxeMac: null,
        zoneId: null,
        trail: {
          pxe: null,
          chainReached: null,
          chainAtMs: null,
          chainDeviceMismatch: false,
          readError: 'no data interface with a MAC',
          handoff: EMPTY_BOOT_HANDOFF,
        },
      }),
    });
    const out = await service.evaluate(DEVICE);
    expect(prefixReadiness.check).not.toHaveBeenCalled();
    expect(out.findings.map((f) => [f.code, f.source])).toEqual([['PXE-107', 'boot-trail']]);
    expect(out.evaluated).toEqual({ hubPrefix: false, bootTrail: false, bootedWithoutDhcp: false, gateway: false });
  });

  it('reports one PXE-107 from the trail when the zone could not be resolved', async () => {
    const { service, prefixRepository, prefixReadiness } = setup({
      trail: trail({
        zoneId: null,
        trail: {
          pxe: null,
          chainReached: null,
          chainAtMs: null,
          chainDeviceMismatch: false,
          readError: 'Device has no zone assigned',
          handoff: EMPTY_BOOT_HANDOFF,
        },
      }),
    });
    const out = await service.evaluate(DEVICE);
    expect(prefixRepository.findBootPrefixForDevice).not.toHaveBeenCalled();
    expect(prefixReadiness.check).not.toHaveBeenCalled();
    expect(out.findings.map((f) => [f.code, f.source])).toEqual([['PXE-107', 'boot-trail']]);
    expect(out.evaluated).toEqual({ hubPrefix: false, bootTrail: false, bootedWithoutDhcp: false, gateway: false });
  });

  it('flags a boot that reached the chain without a bridge decision and raises no trail finding', async () => {
    const { service } = setup({
      trail: trail({
        trail: {
          pxe: null,
          chainReached: true,
          chainAtMs: Date.parse('2026-09-16T11:05:00.000Z'),
          chainDeviceMismatch: false,
          readError: null,
          handoff: EMPTY_BOOT_HANDOFF,
        },
        bootExpected: { expected: true, since: '2026-09-16T11:00:00.000Z', reason: 'active-job' },
      }),
    });
    const out = await service.evaluate(DEVICE);
    expect(out.evaluated.bootedWithoutDhcp).toBe(true);
    expect(out.findings).toEqual([]);
  });

  it('marks the trail unevaluated when redis was unreadable', async () => {
    const { service } = setup({
      trail: trail({
        trail: {
          pxe: null,
          chainReached: null,
          chainAtMs: null,
          chainDeviceMismatch: false,
          readError: 'ECONNREFUSED',
          handoff: EMPTY_BOOT_HANDOFF,
        },
      }),
    });
    const out = await service.evaluate(DEVICE);
    expect(out.evaluated.bootTrail).toBe(false);
    expect(out.findings.map((f) => f.code)).toEqual(['PXE-107']);
  });
});

describe('DeviceBootReadinessService gateway dry-run', () => {
  afterEach(() => vi.restoreAllMocks());

  it('raises PXE-117 when the live netplan is the DHCP fallback on a prefix with no DHCP mode', async () => {
    vi.mocked(renderNetplanYaml).mockReturnValueOnce(buildFallbackDhcpYaml());
    const { service, prefixRepository, contextBuilder } = setup({ dhcpMode: null });
    const out = await service.evaluate(DEVICE);
    expect(contextBuilder.build).toHaveBeenCalledWith(DEVICE);
    expect(renderNetplanYaml).toHaveBeenCalledWith({ device: { id: DEVICE, interfaces: [] } }, { phase: 'live' });
    expect(prefixRepository.getDhcpConfig).toHaveBeenCalledWith(PREFIX);
    expect(out.findings.map((f) => [f.code, f.source, f.prefixId])).toEqual([['PXE-117', 'hub-prefix', PREFIX]]);
    expect(out.evaluated.gateway).toBe(true);
  });

  it('raises nothing when the fallback lands on a prefix the zone bridge serves', async () => {
    vi.mocked(renderNetplanYaml).mockReturnValueOnce(buildFallbackDhcpYaml());
    const { service } = setup({ dhcpMode: 'AUTHORITATIVE' });
    const out = await service.evaluate(DEVICE);
    expect(out.findings).toEqual([]);
    expect(out.evaluated.gateway).toBe(true);
  });

  it('raises PXE-117 when the fallback lands on a served prefix whose bridges answer no DHCP', async () => {
    vi.mocked(renderNetplanYaml).mockReturnValueOnce(buildFallbackDhcpYaml());
    const { service } = setup({
      dhcpMode: 'AUTHORITATIVE',
      bridges: [
        {
          instance_id: 'bridge-a',
          registered_at: String(Date.now() / 1000),
          dhcp_standby_health: JSON.stringify({
            is_leader: false,
            hydrated: false,
            answering: false,
            pxe_port_bound: false,
          }),
        },
      ],
    });
    const out = await service.evaluate(DEVICE);
    expect(out.findings.map((f) => f.code)).toEqual(['PXE-117']);
  });

  it('raises ONB-01 from the same context when the addresses sit only on interfaces without a MAC', async () => {
    vi.mocked(renderNetplanYaml).mockReturnValueOnce(buildFallbackDhcpYaml());
    const { service } = setup({
      dhcpMode: null,
      interfaces: [
        { name: 'eth0', macAddress: MAC, ipAddresses: [] },
        { name: 'enp0s2', macAddress: null, ipAddresses: [{ address: '192.168.200.100/24' }] },
      ],
    });
    const out = await service.evaluate(DEVICE);
    expect(out.findings.map((f) => [f.code, f.source, f.prefixId])).toEqual([['ONB-01', 'hub-prefix', null]]);
    expect(out.findings[0]?.message).toContain('enp0s2');
    expect(out.evaluated.gateway).toBe(true);
  });

  it('raises ONB-01 for a dropped address beside a MAC-bearing NIC that renders statically', async () => {
    const { service } = setup({
      dhcpMode: null,
      interfaces: [
        { name: 'eth0', macAddress: MAC, ipAddresses: [{ address: '192.168.200.100/24' }] },
        { name: 'enp0s2', macAddress: null, ipAddresses: [{ address: '192.168.200.101/24' }] },
      ],
    });
    const out = await service.evaluate(DEVICE);
    expect(out.findings.map((f) => f.code)).toEqual(['ONB-01']);
    expect(out.findings[0]?.message).toContain('enp0s2');
  });

  it('leaves ONB-01 to the flat family and raises nothing for a bridge device with the same rows', async () => {
    vi.mocked(derivePopulation).mockReturnValueOnce('bridge-default');
    const { service } = setup({
      dhcpMode: null,
      interfaces: [
        { name: 'eth0', macAddress: MAC, ipAddresses: [] },
        { name: 'enp0s2', macAddress: null, ipAddresses: [{ address: '192.168.200.100/24' }] },
      ],
    });
    const out = await service.evaluate(DEVICE);
    expect(out.findings).toEqual([]);
    expect(out.evaluated.gateway).toBe(true);
  });

  it('reports the dry-run as not evaluated and warns when the device context cannot be built', async () => {
    const { service, logger } = setup({ buildError: new Error('Device not found') });
    const out = await service.evaluate(DEVICE);
    expect(out.evaluated.gateway).toBe(false);
    expect(out.findings).toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('Device not found'));
  });

  it('skips the dry-run when no prefix was selected', async () => {
    const { service, contextBuilder } = setup({ prefix: null });
    await service.evaluate(DEVICE);
    expect(contextBuilder.build).not.toHaveBeenCalled();
  });
});
