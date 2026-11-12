import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { TagAssignmentRepository } from '@repo/tags';
import type { CascadeDeleteAudit } from 'src/common/cascade-delete/cascade-delete-audit.service';
import type { ContextService } from 'src/common/context/context.service';
import type { LoggerService } from 'src/logger/logger.service';
import { describe, expect, it, vi } from 'vitest';
import type { IpAddressRepository } from '../../ip-address/ip-address.repository';
import type { IpAddressService } from '../../ip-address/ip-address.service';
import type { IpRangeRepository } from '../../ip-range/ip-range.repository';
import type { PrefixRepository } from '../../prefix/prefix.repository';
import type { PrefixService } from '../../prefix/prefix.service';
import type { VlanRepository } from '../../vlan/vlan.repository';
import type { VrfRepository, VrfWithRelations } from '../vrf.repository';
import { VrfService } from '../vrf.service';

const ORG = { id: '11111111-1111-1111-1111-111111111111', name: 'Acme' };
const ZONE = { id: '22222222-2222-2222-2222-222222222222', name: 'phx-1' };

const row: VrfWithRelations = {
  id: 'vrf-1',
  name: 'tenant-9-114-134',
  rd: '65000:9',
  description: null,
  organizationId: ORG.id,
  zoneId: ZONE.id,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
  deletedAt: null,
  organization: ORG,
  zone: ZONE,
  _count: { prefixes: 4, vlans: 2, ips: 41, ipRanges: 1 },
};

function makeService(
  repository: Partial<Record<keyof VrfRepository, unknown>>,
  contents: Partial<CascadeContents> = {},
) {
  const tagAssignments = { tagsByObject: vi.fn().mockResolvedValue(new Map()), taggedIds: vi.fn() };
  const context = {
    organizationId: ORG.id,
    requirePermission: vi.fn(),
    buildAuditPayload: vi.fn(() => ({ triggeredBy: 'user-1', triggeredByEmail: 'owner@example.com' })),
  };
  const cascade = {
    prefixes: { archiveInVrf: vi.fn().mockResolvedValue([]) },
    ipAddresses: { archiveInVrf: vi.fn().mockResolvedValue({ archived: [], releasedDeviceIds: [] }) },
    ipRanges: { archiveInVrf: vi.fn().mockResolvedValue([]) },
    vlans: { archiveInVrf: vi.fn().mockResolvedValue([]) },
    prefixService: { withdrawArchivedAtoms: vi.fn() },
    ipAddressService: { afterArchive: vi.fn() },
    audit: {
      requirePermissions: vi.fn((keys: string[]) => keys.map(() => 'intent-1')),
      recordEvents: vi.fn(),
      supersede: vi.fn(),
    },
    ...contents,
  };
  const service = new VrfService(
    repository as unknown as VrfRepository,
    cascade.prefixes as unknown as PrefixRepository,
    cascade.ipAddresses as unknown as IpAddressRepository,
    cascade.ipRanges as unknown as IpRangeRepository,
    cascade.vlans as unknown as VlanRepository,
    cascade.prefixService as unknown as PrefixService,
    cascade.ipAddressService as unknown as IpAddressService,
    cascade.audit as unknown as CascadeDeleteAudit,
    context as unknown as ContextService,
    tagAssignments as unknown as TagAssignmentRepository,
    { log: vi.fn() } as unknown as LoggerService,
  );
  return { service, tagAssignments, cascade };
}

interface CascadeContents {
  prefixes: { archiveInVrf: ReturnType<typeof vi.fn> };
  ipAddresses: { archiveInVrf: ReturnType<typeof vi.fn> };
  ipRanges: { archiveInVrf: ReturnType<typeof vi.fn> };
  vlans: { archiveInVrf: ReturnType<typeof vi.fn> };
  prefixService: { withdrawArchivedAtoms: ReturnType<typeof vi.fn> };
  ipAddressService: { afterArchive: ReturnType<typeof vi.fn> };
  audit: {
    requirePermissions: ReturnType<typeof vi.fn>;
    recordEvents: ReturnType<typeof vi.fn>;
    supersede: ReturnType<typeof vi.fn>;
  };
}

interface Holdings {
  held?: typeof EMPTY;
  foreign?: typeof EMPTY;
  leftAfterCascade?: typeof EMPTY;
  transaction?: VrfRepository['transaction'];
}

function cascadeRepository({
  held = FULL,
  foreign = EMPTY,
  leftAfterCascade = EMPTY,
  transaction = (run) => run(tx),
}: Holdings = {}) {
  let cascaded = false;
  return {
    restore: vi.fn().mockResolvedValue({ ...row }),
    findWithRelations: vi.fn().mockResolvedValue(row),
    heldCounts: vi.fn(async (_id: string, _client?: unknown, scope = 'own') => {
      if (scope === 'foreign') return foreign;
      return cascaded ? leftAfterCascade : held;
    }),
    transaction: vi.fn(transaction),
    lockForCascade: vi.fn(),
    deleteGatewaysHeldBy: vi.fn(async () => {
      cascaded = true;
      return [{ id: 'gw-1' }];
    }),
    archiveInTransaction: vi.fn().mockResolvedValue({ ...row, deletedAt: new Date() }),
  };
}

const tx = { client: { kind: 'transaction-client' } } as unknown as Parameters<
  Parameters<VrfRepository['transaction']>[0]
>[0];

const EMPTY = { prefix: 0, vlan: 0, 'ip-address': 0, 'ip-range': 0, gateway: 0 };
const FULL = { prefix: 4, vlan: 2, 'ip-address': 41, 'ip-range': 1, gateway: 1 };
const prefix = { id: 'prefix-1', prefix: '10.0.0.0/24', zoneId: ZONE.id, vrrpVipId: null };
const ip = { id: 'ip-1', address: '10.0.0.5/24', interfaceId: null };

describe('VrfService', () => {
  it('maps the relation counts and tags of every listed vrf', async () => {
    const { service } = makeService({
      listVrfs: vi
        .fn()
        .mockResolvedValue({ data: [row], meta: { page: 1, pageSize: 50, totalItems: 1, totalPages: 1 } }),
    });

    const result = await service.listVrfs({ page: 1 });

    expect(result.data[0]).toMatchObject({
      organization: ORG,
      zone: ZONE,
      prefixCount: 4,
      vlanCount: 2,
      ipAddressCount: 41,
      ipRangeCount: 1,
      tags: [],
    });
    expect(result.data[0]).not.toHaveProperty('_count');
  });

  it('narrows the list to the vrfs carrying the requested tags', async () => {
    const listVrfs = vi
      .fn()
      .mockResolvedValue({ data: [], meta: { page: 1, pageSize: 50, totalItems: 0, totalPages: 0 } });
    const { service, tagAssignments } = makeService({ listVrfs });
    tagAssignments.taggedIds.mockResolvedValue(['vrf-1']);

    await service.listVrfs({ page: 1, tagId: ['tag-1'] });

    expect(listVrfs).toHaveBeenCalledWith({ page: 1 }, ['vrf-1']);
  });

  it('rejects an update that moves the vrf into a zone the organization does not own', async () => {
    const { service } = makeService({
      restore: vi.fn().mockResolvedValue({ ...row }),
      ensureValidRd: vi.fn(),
      ensureZone: vi.fn().mockRejectedValue(new NotFoundException('Zone not found')),
      save: vi.fn(),
    });

    await expect(service.updateVrf('vrf-1', { zoneId: '33333333-3333-3333-3333-333333333333' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('refuses to delete a vrf that still holds records and names what it holds', async () => {
    const repository = cascadeRepository({ held: { ...EMPTY, prefix: 1, 'ip-address': 41, 'ip-range': 1 } });
    const { service } = makeService(repository);

    await expect(service.archiveVrf('vrf-1')).rejects.toThrow(
      new ConflictException(
        'Cannot delete VRF: it still holds 1 prefix, 41 IP addresses and 1 IP range. Move or delete them first.',
      ),
    );
    expect(repository.archiveInTransaction).not.toHaveBeenCalled();
  });

  it('refuses to delete a vrf that holds nothing but gateways', async () => {
    const repository = cascadeRepository({ held: { ...EMPTY, gateway: 2 } });
    const { service } = makeService(repository);

    await expect(service.archiveVrf('vrf-1')).rejects.toThrow(
      'Cannot delete VRF: it still holds 2 gateways. Move or delete them first.',
    );
    expect(repository.archiveInTransaction).not.toHaveBeenCalled();
  });

  it('counts what an empty vrf holds under its scope locks before archiving it in the same transaction', async () => {
    const repository = cascadeRepository({ held: EMPTY });
    const { service } = makeService(repository);

    await service.archiveVrf('vrf-1');

    expect(repository.lockForCascade).toHaveBeenCalledWith('vrf-1', tx);
    expect(repository.heldCounts).toHaveBeenCalledWith('vrf-1', tx.client, 'foreign');
    expect(repository.heldCounts).toHaveBeenCalledWith('vrf-1', tx.client);
    expect(repository.lockForCascade.mock.invocationCallOrder[0]).toBeLessThan(
      repository.heldCounts.mock.invocationCallOrder[0],
    );
    expect(repository.archiveInTransaction).toHaveBeenCalledWith(expect.objectContaining({ id: 'vrf-1' }), tx);
  });

  it('counts what a forced delete would remove, gateways included, with the permission each needs', async () => {
    const { service } = makeService(cascadeRepository());

    await expect(service.deleteImpact('vrf-1')).resolves.toEqual({
      permission: 'ipam:delete',
      removes: [
        { recordType: 'prefix', count: 4, permission: 'ipam:delete' },
        { recordType: 'vlan', count: 2, permission: 'ipam:delete' },
        { recordType: 'ip-address', count: 41, permission: 'ipam:delete' },
        { recordType: 'ip-range', count: 1, permission: 'ipam:delete' },
        { recordType: 'gateway', count: 1, permission: 'ipam:delete' },
      ],
      refusal: null,
    });
  });

  it('refuses a plain or forced delete, and says why in the preview, when another org points records at the vrf', async () => {
    const repository = cascadeRepository({ foreign: { ...EMPTY, prefix: 1 } });
    const { service, cascade } = makeService(repository);
    const refusal =
      'This VRF is tied to 1 prefix another organization owns, so it cannot be force-deleted. Ask an operator to detach them first.';

    await expect(service.deleteImpact('vrf-1')).resolves.toMatchObject({ refusal });
    await expect(service.archiveVrf('vrf-1')).rejects.toThrow(new ConflictException(refusal));
    await expect(service.archiveVrf('vrf-1', true)).rejects.toThrow(new ConflictException(refusal));

    expect(repository.archiveInTransaction).not.toHaveBeenCalled();
    expect(repository.deleteGatewaysHeldBy).not.toHaveBeenCalled();
    expect(cascade.prefixes.archiveInVrf).not.toHaveBeenCalled();
  });

  it('rolls the cascade back when it leaves a counted record behind', async () => {
    const repository = cascadeRepository({ leftAfterCascade: { ...EMPTY, vlan: 1 } });
    const { service, cascade } = makeService(repository);

    await expect(service.archiveVrf('vrf-1', true)).rejects.toThrow('VRF cascade left 1 VLAN behind');

    expect(repository.archiveInTransaction).not.toHaveBeenCalled();
    expect(cascade.audit.recordEvents).not.toHaveBeenCalled();
    expect(cascade.audit.supersede).not.toHaveBeenCalled();
  });

  it('archives a vrf with everything it holds in one transaction and records an event for each record', async () => {
    const repository = cascadeRepository();
    const { service, cascade } = makeService(repository, {
      prefixes: { archiveInVrf: vi.fn().mockResolvedValue([prefix]) },
      ipAddresses: { archiveInVrf: vi.fn().mockResolvedValue({ archived: [ip], releasedDeviceIds: ['dev-1'] }) },
      ipRanges: { archiveInVrf: vi.fn().mockResolvedValue([{ id: 'range-1', start: '10.0.0.100', end: '10.0.0.120' }]) },
      vlans: { archiveInVrf: vi.fn().mockResolvedValue([{ id: 'vlan-1', name: 'v120' }]) },
    });

    await service.archiveVrf('vrf-1', true);

    expect(repository.transaction).toHaveBeenCalledTimes(1);
    for (const archive of [cascade.prefixes, cascade.ipRanges, cascade.ipAddresses, cascade.vlans]) {
      expect(archive.archiveInVrf).toHaveBeenCalledWith('vrf-1', tx);
    }
    expect(repository.deleteGatewaysHeldBy).toHaveBeenCalledWith('vrf-1', tx);
    expect(repository.archiveInTransaction).toHaveBeenCalledWith(expect.objectContaining({ id: 'vrf-1' }), tx);
    const [client, removed, root] = cascade.audit.recordEvents.mock.calls[0];
    expect(client).toBe(tx.client);
    expect(root).toMatchObject({ table: 'Vrf', id: 'vrf-1' });
    expect(removed.map((record: { table: string; id: string }) => `${record.table}:${record.id}`)).toEqual([
      'Vrf:vrf-1',
      'Gateway:gw-1',
      'Prefix:prefix-1',
      'IpRange:range-1',
      'IpAddress:ip-1',
      'Vlan:vlan-1',
    ]);
    expect(cascade.audit.supersede).toHaveBeenCalledWith(['intent-1']);
    expect(cascade.prefixService.withdrawArchivedAtoms).toHaveBeenCalledWith(prefix);
    expect(cascade.ipAddressService.afterArchive).toHaveBeenCalledWith(ip, []);
  });

  it('needs ipam:delete, which every kind a vrf holds shares, before anything is archived', async () => {
    const repository = cascadeRepository();
    const { service, cascade } = makeService(repository);

    await service.archiveVrf('vrf-1', true);

    expect(cascade.audit.requirePermissions).toHaveBeenNthCalledWith(1, ['ipam:delete']);
    expect(cascade.audit.requirePermissions.mock.calls).toEqual([[['ipam:delete']], [[]]]);
  });

  it('removes nothing when the caller may not delete', async () => {
    const repository = cascadeRepository();
    const { service, cascade } = makeService(repository, {
      audit: {
        requirePermissions: vi.fn(() => {
          throw new ForbiddenException();
        }),
        recordEvents: vi.fn(),
        supersede: vi.fn(),
      },
    });

    await expect(service.archiveVrf('vrf-1', true)).rejects.toBeInstanceOf(ForbiddenException);

    expect(repository.transaction).not.toHaveBeenCalled();
    expect(cascade.prefixes.archiveInVrf).not.toHaveBeenCalled();
  });

  it('withdraws no atoms and leaves its intents pending when the cascade rolls back', async () => {
    const repository = cascadeRepository({ transaction: () => Promise.reject(new Error('serialization failure')) });
    const { service, cascade } = makeService(repository);

    await expect(service.archiveVrf('vrf-1', true)).rejects.toThrow('serialization failure');

    expect(cascade.audit.supersede).not.toHaveBeenCalled();
    expect(cascade.prefixService.withdrawArchivedAtoms).not.toHaveBeenCalled();
    expect(cascade.ipAddressService.afterArchive).not.toHaveBeenCalled();
  });
});
