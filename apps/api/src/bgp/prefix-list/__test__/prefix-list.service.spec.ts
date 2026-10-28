import { afterEach, describe, expect, it, vi } from 'vitest';

import { BgpSessionRecord } from '../../bgp-session/bgp-session.record';
import { PrefixListPresenter } from '../prefix-list.presenter';
import { PrefixListRecord } from '../prefix-list.record';
import { PrefixListService } from '../prefix-list.service';

const row = {
  id: 'pl-1',
  name: 'customer-prefixes',
  description: null,
  family: 'ipv4',
  organizationId: 'org-1',
  organization: { id: 'org-1', name: 'Hydra Host' },
  rules: [],
  createdAt: new Date('2026-09-01T00:00:00Z'),
  updatedAt: new Date('2026-09-02T00:00:00Z'),
};

const { rules: _rules, ...listFields } = row;
const listRow = { ...listFields, _count: { rules: 3 } };

const meta = { page: 2, pageSize: 25, totalItems: 51, totalPages: 3 };

describe('PrefixListService', () => {
  afterEach(() => vi.restoreAllMocks());

  describe('list', () => {
    it('forwards the whole query to listPaginated, keeps meta and presents every row with its rule and session counts', async () => {
      const listPaginated = vi.spyOn(PrefixListRecord, 'listPaginated').mockResolvedValue({ data: [listRow], meta });
      const countSessions = vi
        .spyOn(BgpSessionRecord, 'countDistinctByPrefixListIds')
        .mockResolvedValue(new Map([[row.id, 2]]));
      const query = { page: 2, pageSize: 25, sort: 'name:desc', search: 'customer', family: 'ipv4' as const };

      const result = await new PrefixListService().list(query);

      expect(listPaginated).toHaveBeenCalledWith(query);
      expect(countSessions).toHaveBeenCalledWith([row.id]);
      expect(result.meta).toEqual(meta);
      expect(result.data).toEqual([PrefixListPresenter.toListItem(listRow, 2)]);
      expect(result.data[0]?.sessionCount).toBe(2);
      expect(result.data[0]?.ruleCount).toBe(3);
      expect(result.data[0]).not.toHaveProperty('rules');
    });

    it('returns an empty page untouched', async () => {
      vi.spyOn(BgpSessionRecord, 'countDistinctByPrefixListIds').mockResolvedValue(new Map());
      vi.spyOn(PrefixListRecord, 'listPaginated').mockResolvedValue({
        data: [],
        meta: { ...meta, totalItems: 0, totalPages: 0 },
      });

      const result = await new PrefixListService().list({ page: 1 });

      expect(result).toEqual({ data: [], meta: { ...meta, totalItems: 0, totalPages: 0 } });
    });
  });
});
