import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TargetRegistry } from '../target-registry';
import { TargetsController } from '../targets.controller';
import { TelegrafConfigCheck } from '../telegraf-config-check';

const registry = { replaceAll: vi.fn(), upsert: vi.fn(), remove: vi.fn(), setZoneConfig: vi.fn() };
const configCheck = { check: vi.fn<(toml: string) => Promise<string | null>>() };
let controller: TargetsController;

beforeEach(async () => {
  registry.replaceAll.mockReset();
  registry.upsert.mockReset();
  registry.remove.mockReset();
  registry.setZoneConfig.mockReset().mockReturnValue(true);
  configCheck.check.mockReset().mockResolvedValue(null);
  const moduleRef = await Test.createTestingModule({
    controllers: [TargetsController],
    providers: [
      { provide: TargetRegistry, useValue: registry },
      { provide: TelegrafConfigCheck, useValue: configCheck },
    ],
  }).compile();
  controller = moduleRef.get(TargetsController);
});

describe('TargetsController', () => {
  it('replaces the registry with the pushed snapshot, preserving every field', async () => {
    await controller.snapshot({
      devices: [
        {
          device_id: 'a',
          kind: 'server',
          pdu_profile: null,
          bmc_ip: '10.0.0.1',
          address_families: ['ipv4'],
          icmp_addresses: { ipv4: '10.0.0.2' },
          monitoring_tier: 'full',
        },
      ],
    });

    expect(registry.replaceAll).toHaveBeenCalledWith([
      {
        device_id: 'a',
        kind: 'server',
        pdu_profile: null,
        bmc_ip: '10.0.0.1',
        address_families: ['ipv4'],
        icmp_addresses: { ipv4: '10.0.0.2' },
        monitoring_tier: 'full',
      },
    ]);
  });

  it('rejects an invalid snapshot body', async () => {
    await expect(controller.snapshot({})).rejects.toThrow();
    expect(registry.replaceAll).not.toHaveBeenCalled();
  });

  it('applies the zone config without an addendum telegraf refuses, and still replaces the targets', async () => {
    configCheck.check.mockResolvedValue('plugin inputs.ping: fields ["urlz"] were not used');

    await controller.snapshot({
      devices: [],
      zone_config: {
        intervalsSeconds: {
          icmp: null,
          chassis_status: null,
          sensors: null,
          health: null,
          inventory: null,
          pdu_snmp: null,
          cdu: null,
        },
        scrapeTimeoutSeconds: null,
        snmpTimeoutSeconds: null,
        pingCount: null,
        addendum: '[[inputs.ping]]\nurls = ["10.9.9.9"]\n',
        pausedDeviceIds: [],
      },
    });

    expect(configCheck.check).toHaveBeenCalledWith(expect.stringContaining('origin = "addendum"'));
    expect(registry.setZoneConfig).toHaveBeenCalledWith(expect.objectContaining({ addendum: null }));
    expect(registry.replaceAll).toHaveBeenCalledWith([]);
  });

  it('upserts with the path device id and mapped descriptor', () => {
    controller.upsert('dev-1', { kind: 'pdu', pdu_profile: 'eaton' });

    expect(registry.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ device_id: 'dev-1', kind: 'pdu', pdu_profile: 'eaton' }),
    );
  });

  it('rejects an invalid upsert body', () => {
    expect(() => controller.upsert('dev-1', { monitoring_tier: 'nonsense' })).toThrow();
    expect(registry.upsert).not.toHaveBeenCalled();
  });

  it('removes by device id', () => {
    controller.remove('dev-1');
    expect(registry.remove).toHaveBeenCalledWith('dev-1');
  });
});
