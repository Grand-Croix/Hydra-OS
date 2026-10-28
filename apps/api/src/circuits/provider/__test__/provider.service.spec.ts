import type { ContextService } from 'src/common/context/context.service';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ProviderPresenter } from '../provider.presenter';
import { ProviderRecord } from '../provider.record';
import { ProviderService } from '../provider.service';

const row = {
  id: 'p-1',
  name: 'Cogent',
  slug: 'cogent',
  description: 'Cogent Communications',
  comments: null,
  createdAt: new Date('2026-09-01T00:00:00Z'),
  updatedAt: new Date('2026-09-02T00:00:00Z'),
};

const meta = { page: 2, pageSize: 25, totalItems: 51, totalPages: 3 };

const build = () => new ProviderService({ requireInstanceOperator: vi.fn() } as unknown as ContextService);

describe('ProviderService', () => {
  afterEach(() => vi.restoreAllMocks());

  describe('list', () => {
    it('forwards the whole query to listPaginated, keeps meta and presents every row', async () => {
      const record: ProviderRecord = ProviderRecord.fromRow(row);
      const listPaginated = vi.spyOn(ProviderRecord, 'listPaginated').mockResolvedValue({ data: [record], meta });
      const query = { page: 2, pageSize: 25, sort: 'name:desc', search: 'cog' };

      const result = await build().list(query);

      expect(listPaginated).toHaveBeenCalledWith(query);
      expect(result.meta).toEqual(meta);
      expect(result.data).toEqual([ProviderPresenter.toResponse(record)]);
      expect(result.data[0]?.id).toBe(row.id);
    });

    it('presents circuitCount and networkCount from the row _count', () => {
      const record: ProviderRecord = ProviderRecord.fromRow({ ...row, _count: { circuits: 3, networks: 1 } });
      const presented = ProviderPresenter.toResponse(record);

      expect(presented.circuitCount).toBe(3);
      expect(presented.networkCount).toBe(1);
    });

    it('defaults counts to 0 when _count is absent', () => {
      const record: ProviderRecord = ProviderRecord.fromRow(row);
      const presented = ProviderPresenter.toResponse(record);

      expect(presented.circuitCount).toBe(0);
      expect(presented.networkCount).toBe(0);
    });

    it('returns an empty page untouched', async () => {
      vi.spyOn(ProviderRecord, 'listPaginated').mockResolvedValue({
        data: [],
        meta: { ...meta, totalItems: 0, totalPages: 0 },
      });

      const result = await build().list({ page: 1 });

      expect(result).toEqual({ data: [], meta: { ...meta, totalItems: 0, totalPages: 0 } });
    });
  });
});
