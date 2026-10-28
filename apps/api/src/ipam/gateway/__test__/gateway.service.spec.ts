import type { ContextService } from 'src/common/context/context.service';
import { describe, expect, it, vi } from 'vitest';
import type { IpamChangelogWriter } from '../../changelog/changelog.writer';
import type { GatewayRepository } from '../gateway.repository';
import { GatewayService } from '../gateway.service';

const gateway = {
  id: 'gw-1',
  routingPriority: 10,
  vrfId: 'vrf-1',
  gatewayIpId: 'ip-1',
  prefixId: 'pfx-1',
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
  vrf: { id: 'vrf-1', name: 'blue' },
  gatewayIp: { id: 'ip-1', address: '10.0.0.1/24' },
  prefix: { id: 'pfx-1', prefix: '10.0.0.0/24' },
};

function build() {
  const repo = {
    findById: vi.fn().mockResolvedValue(gateway),
    create: vi.fn().mockResolvedValue(gateway),
    update: vi.fn().mockResolvedValue({ ...gateway, routingPriority: 20 }),
    delete: vi.fn(),
  };
  const record = vi.fn();
  const service = new GatewayService(
    { organizationId: 'org-1', requirePermission: vi.fn() } as unknown as ContextService,
    repo as unknown as GatewayRepository,
    { record } as unknown as IpamChangelogWriter,
  );
  return { service, record };
}

const columns = {
  id: 'gw-1',
  routingPriority: 10,
  vrfId: 'vrf-1',
  gatewayIpId: 'ip-1',
  prefixId: 'pfx-1',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('GatewayService changelog', () => {
  it('records a create with the gateway columns only', async () => {
    const { service, record } = build();

    await service.create({ prefixId: 'pfx-1', gatewayIpId: 'ip-1' });

    expect(record).toHaveBeenCalledWith('Gateway', 'gw-1', null, columns);
  });

  it('records an update with the row before and after', async () => {
    const { service, record } = build();

    await service.update('gw-1', { routingPriority: 20 });

    expect(record).toHaveBeenCalledWith('Gateway', 'gw-1', columns, { ...columns, routingPriority: 20 });
  });

  it('records a delete with no after snapshot', async () => {
    const { service, record } = build();

    await service.delete('gw-1');

    expect(record).toHaveBeenCalledWith('Gateway', 'gw-1', columns, null);
  });
});
