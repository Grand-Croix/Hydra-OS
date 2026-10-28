import { NotFoundException } from '@nestjs/common';
import type { TagAssignmentRepository } from '@repo/tags';
import type { ContextService } from 'src/common/context/context.service';
import { describe, expect, it, vi } from 'vitest';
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

function makeService(repository: Partial<VrfRepository>) {
  const tagAssignments = { tagsByObject: vi.fn().mockResolvedValue(new Map()), taggedIds: vi.fn() };
  const context = { organizationId: ORG.id, requirePermission: vi.fn() };
  const service = new VrfService(
    repository as VrfRepository,
    context as unknown as ContextService,
    tagAssignments as unknown as TagAssignmentRepository,
  );
  return { service, tagAssignments };
}

describe('VrfService', () => {
  it('maps the relation counts and tags of every listed vrf', async () => {
    const { service } = makeService({
      listVrfs: vi.fn().mockResolvedValue({ data: [row], meta: { page: 1, pageSize: 50, totalItems: 1, totalPages: 1 } }),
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
    const listVrfs = vi.fn().mockResolvedValue({ data: [], meta: { page: 1, pageSize: 50, totalItems: 0, totalPages: 0 } });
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
});
