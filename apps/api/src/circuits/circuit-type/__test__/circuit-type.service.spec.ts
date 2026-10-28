import type { ContextService } from 'src/common/context/context.service';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CircuitTypePresenter } from '../circuit-type.presenter';
import { CircuitTypeRecord } from '../circuit-type.record';
import { CircuitTypeService } from '../circuit-type.service';

const row = {
  id: 'ct-1',
  name: 'Cross Connect',
  slug: 'cross-connect',
  color: '22c55e',
  description: null,
  createdAt: new Date('2026-09-01T00:00:00Z'),
  updatedAt: new Date('2026-09-02T00:00:00Z'),
};

const meta = { page: 2, pageSize: 25, totalItems: 51, totalPages: 3 };

const build = () => new CircuitTypeService({ requireInstanceOperator: vi.fn() } as unknown as ContextService);

describe('CircuitTypeService', () => {
  afterEach(() => vi.restoreAllMocks());

  describe('list', () => {
    it('forwards the whole query to listPaginated, keeps meta and presents every row', async () => {
      const record: CircuitTypeRecord = CircuitTypeRecord.fromRow(row);
      const listPaginated = vi.spyOn(CircuitTypeRecord, 'listPaginated').mockResolvedValue({ data: [record], meta });
      const query = { page: 2, pageSize: 25, sort: 'name:desc', search: 'cross' };

      const result = await build().list(query);

      expect(listPaginated).toHaveBeenCalledWith(query);
      expect(result.meta).toEqual(meta);
      expect(result.data).toEqual([CircuitTypePresenter.toResponse(record)]);
      expect(result.data[0]?.id).toBe(row.id);
    });

    it('presents circuitCount from the row _count and defaults to 0', () => {
      const counted: CircuitTypeRecord = CircuitTypeRecord.fromRow({ ...row, _count: { circuits: 44 } });
      const uncounted: CircuitTypeRecord = CircuitTypeRecord.fromRow(row);

      expect(CircuitTypePresenter.toResponse(counted).circuitCount).toBe(44);
      expect(CircuitTypePresenter.toResponse(uncounted).circuitCount).toBe(0);
    });

    it('returns an empty page untouched', async () => {
      vi.spyOn(CircuitTypeRecord, 'listPaginated').mockResolvedValue({
        data: [],
        meta: { ...meta, totalItems: 0, totalPages: 0 },
      });

      const result = await build().list({ page: 1 });

      expect(result).toEqual({ data: [], meta: { ...meta, totalItems: 0, totalPages: 0 } });
    });
  });
});
