import { TagAssignmentRepository } from '@repo/tags';
import type { ContextService } from 'src/common/context/context.service';
import type { GatewayRepository } from 'src/ipam/gateway/gateway.repository';
import { describe, expect, it, vi } from 'vitest';
import type { PrefixRepository } from '../prefix.repository';
import { PrefixService } from '../prefix.service';

const TAG = { id: 'tag-1', name: 'uplink', slug: 'uplink', color: null };

function treeRow(id: string, prefix: string, parentId: string | null) {
  return {
    id,
    prefix,
    parentId,
    status: 'ACTIVE',
    role: null,
    organizationId: 'org-1',
    vrfId: null,
    vrfName: null,
    zoneId: 'zone-1',
    zoneName: 'phx-1',
    usedCount: 0,
  };
}

function build() {
  const repository = {
    listPrefixes: vi.fn().mockResolvedValue({
      data: [{ id: 'prefix-1' }, { id: 'prefix-2' }],
      meta: { page: 1, pageSize: 50, totalItems: 2, totalPages: 1 },
    }),
    findPrefixDetail: vi.fn().mockResolvedValue({ id: 'prefix-1' }),
    listPrefixTreeRows: vi
      .fn()
      .mockResolvedValue([
        treeRow('root', '10.0.0.0/16', null),
        treeRow('child', '10.0.0.0/24', 'root'),
        treeRow('grandchild', '10.0.0.0/26', 'child'),
      ]),
  };
  const contextService = { requirePermission: vi.fn() };
  const tagAssignments = { tagsByObject: vi.fn().mockResolvedValue(new Map([['prefix-1', [TAG]]])) };
  const service = new PrefixService(
    repository as unknown as PrefixRepository,
    {} as GatewayRepository,
    contextService as unknown as ContextService,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    tagAssignments as unknown as TagAssignmentRepository,
  );
  return { service, tagAssignments, contextService, repository };
}

describe('PrefixService reads', () => {
  it('attaches each prefix its tags in one lookup for the page', async () => {
    const { service, tagAssignments, contextService } = build();

    const page = await service.listPrefixes({ page: 1 });

    expect(contextService.requirePermission).toHaveBeenCalledWith('ipam', 'read');
    expect(tagAssignments.tagsByObject).toHaveBeenCalledWith('PREFIX', ['prefix-1', 'prefix-2']);
    expect(page.data).toEqual([
      { id: 'prefix-1', tags: [TAG] },
      { id: 'prefix-2', tags: [] },
    ]);
  });

  it('attaches tags to a single read', async () => {
    const { service } = build();

    await expect(service.findById('prefix-1')).resolves.toEqual({ id: 'prefix-1', tags: [TAG] });
  });

  it('nests the scoped prefixes and cuts them at the requested depth', async () => {
    const { service, repository, contextService } = build();

    const [root] = await service.getPrefixTree({ zoneId: 'zone-1', depth: 2 });

    expect(contextService.requirePermission).toHaveBeenCalledWith('ipam', 'read');
    expect(repository.listPrefixTreeRows).toHaveBeenCalledWith({ zoneId: 'zone-1', depth: 2 });
    expect(root).toMatchObject({ id: 'root', depth: 1, childCount: 1, zone: { id: 'zone-1', name: 'phx-1' } });
    expect(root.children).toEqual([expect.objectContaining({ id: 'child', childCount: 1 })]);
    expect(root.children?.[0].children).toBeUndefined();
  });
});
