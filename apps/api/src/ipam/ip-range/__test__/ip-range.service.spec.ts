import { TagAssignmentRepository } from '@repo/tags';
import type { DhcpConfigPublisherService } from 'src/brokkr-bridge/dhcp/dhcp-config-publisher.service';
import type { ContextService } from 'src/common/context/context.service';
import { describe, expect, it, vi } from 'vitest';
import type { IpRangeRepository } from '../ip-range.repository';
import { IpRangeService } from '../ip-range.service';

const TAG = { id: 'tag-1', name: 'pool', color: null };

function build() {
  const repository = {
    listIpRanges: vi.fn().mockResolvedValue({
      data: [{ id: 'range-1' }, { id: 'range-2' }],
      meta: { page: 1, pageSize: 50, totalItems: 2, totalPages: 1 },
    }),
    findById: vi.fn().mockResolvedValue({ id: 'range-1' }),
  };
  const tagAssignments = { tagsByObject: vi.fn().mockResolvedValue(new Map([['range-1', [TAG]]])) };
  const service = new IpRangeService(
    repository as unknown as IpRangeRepository,
    { requirePermission: vi.fn() } as unknown as ContextService,
    {} as DhcpConfigPublisherService,
    tagAssignments as unknown as TagAssignmentRepository,
  );
  return { service, tagAssignments };
}

describe('IpRangeService', () => {
  it('attaches each range its tags in one lookup for the page', async () => {
    const { service, tagAssignments } = build();

    const page = await service.listIpRanges({ page: 1 });

    expect(tagAssignments.tagsByObject).toHaveBeenCalledWith('IP_RANGE', ['range-1', 'range-2']);
    expect(page.data).toEqual([
      { id: 'range-1', tags: [TAG] },
      { id: 'range-2', tags: [] },
    ]);
  });

  it('attaches tags to a single read', async () => {
    const { service } = build();

    await expect(service.findById('range-1')).resolves.toEqual({ id: 'range-1', tags: [TAG] });
  });
});
