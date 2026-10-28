import { afterEach, describe, expect, it, vi } from 'vitest';

import { BgpPeerGroupPresenter } from '../bgp-peer-group.presenter';
import { BgpPeerGroupRecord } from '../bgp-peer-group.record';
import { BgpPeerGroupService } from '../bgp-peer-group.service';

const row = {
  id: 'pg-1',
  name: 'upstream-transit',
  description: null,
  organizationId: 'org-1',
  organization: { id: 'org-1', name: 'Hydra Host' },
  _count: { sessions: 2 },
  createdAt: new Date('2026-09-01T00:00:00Z'),
  updatedAt: new Date('2026-09-02T00:00:00Z'),
};

const meta = { page: 2, pageSize: 25, totalItems: 51, totalPages: 3 };

describe('BgpPeerGroupService', () => {
  afterEach(() => vi.restoreAllMocks());

  describe('list', () => {
    it('forwards the whole query to listPaginated, keeps meta and presents every row', async () => {
      const record: BgpPeerGroupRecord = BgpPeerGroupRecord.fromRow(row);
      const listPaginated = vi.spyOn(BgpPeerGroupRecord, 'listPaginated').mockResolvedValue({ data: [record], meta });
      const query = { page: 2, pageSize: 25, sort: 'name:desc', search: 'upstream' };

      const result = await new BgpPeerGroupService().list(query);

      expect(listPaginated).toHaveBeenCalledWith(query);
      expect(result.meta).toEqual(meta);
      expect(result.data).toEqual([BgpPeerGroupPresenter.toResponse(record)]);
      expect(result.data[0]?.id).toBe(row.id);
    });

    it('returns an empty page untouched', async () => {
      vi.spyOn(BgpPeerGroupRecord, 'listPaginated').mockResolvedValue({
        data: [],
        meta: { ...meta, totalItems: 0, totalPages: 0 },
      });

      const result = await new BgpPeerGroupService().list({ page: 1 });

      expect(result).toEqual({ data: [], meta: { ...meta, totalItems: 0, totalPages: 0 } });
    });
  });
});
