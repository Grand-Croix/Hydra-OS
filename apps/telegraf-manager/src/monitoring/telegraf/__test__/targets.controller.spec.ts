import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TargetRegistry } from '../target-registry';
import { TargetsController } from '../targets.controller';

const registry = { replaceAll: vi.fn(), upsert: vi.fn(), remove: vi.fn() };
let controller: TargetsController;

beforeEach(async () => {
  registry.replaceAll.mockReset();
  registry.upsert.mockReset();
  registry.remove.mockReset();
  const moduleRef = await Test.createTestingModule({
    controllers: [TargetsController],
    providers: [{ provide: TargetRegistry, useValue: registry }],
  }).compile();
  controller = moduleRef.get(TargetsController);
});

describe('TargetsController', () => {
  it('replaces the registry with the pushed snapshot, preserving every field', () => {
    controller.snapshot({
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

  it('rejects an invalid snapshot body', () => {
    expect(() => controller.snapshot({})).toThrow();
    expect(registry.replaceAll).not.toHaveBeenCalled();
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
