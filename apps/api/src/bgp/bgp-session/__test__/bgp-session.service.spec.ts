import { BgpSessionStatus, DeviceRole } from '@repo/database';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BgpSessionPresenter } from '../bgp-session.presenter';
import { BgpSessionRecord } from '../bgp-session.record';
import { BgpSessionService } from '../bgp-session.service';

const row = {
  id: 's-1',
  name: 'upstream-cogent',
  status: BgpSessionStatus.ACTIVE,
  description: null,
  deviceId: 'dev-1',
  localAsnId: null,
  remoteAsnId: null,
  localAddressId: null,
  remoteAddressId: null,
  peerGroupId: null,
  prefixListInId: null,
  prefixListOutId: null,
  circuitId: 'c-1',
  organizationId: 'org-1',
  device: { id: 'dev-1', name: 'softgate-1', role: DeviceRole.Router },
  localAsn: { id: 'a-1', asn: 4200001006 },
  remoteAsn: null,
  localAddress: null,
  remoteAddress: null,
  peerGroup: null,
  prefixListIn: null,
  prefixListOut: null,
  circuit: { id: 'c-1', cid: 'Ark-Transit-A' },
  organization: { id: 'org-1', name: 'Hydra Host' },
  createdAt: new Date('2026-09-01T00:00:00Z'),
  updatedAt: new Date('2026-09-02T00:00:00Z'),
};

const meta = { page: 2, pageSize: 25, totalItems: 51, totalPages: 3 };

describe('BgpSessionService', () => {
  afterEach(() => vi.restoreAllMocks());

  describe('list', () => {
    it('forwards the whole query to listPaginated, keeps meta and presents every row', async () => {
      const record: BgpSessionRecord = BgpSessionRecord.fromRow(row);
      const listPaginated = vi.spyOn(BgpSessionRecord, 'listPaginated').mockResolvedValue({ data: [record], meta });
      const query = {
        page: 2,
        pageSize: 25,
        sort: 'name:desc',
        search: 'cogent',
        deviceId: 'dev-1',
        status: BgpSessionStatus.ACTIVE,
      };

      const result = await new BgpSessionService().list(query);

      expect(listPaginated).toHaveBeenCalledWith(query);
      expect(result.meta).toEqual(meta);
      expect(result.data).toEqual([BgpSessionPresenter.toResponse(record)]);
      expect(result.data[0]?.id).toBe(row.id);
      expect(result.data[0]?.device).toEqual({ id: 'dev-1', name: 'softgate-1', role: DeviceRole.Router });
      expect(result.data[0]?.localAsn).toEqual({ id: 'a-1', asn: 4200001006 });
      expect(result.data[0]?.circuit).toEqual({ id: 'c-1', cid: 'Ark-Transit-A' });
    });

    it('returns an empty page untouched', async () => {
      vi.spyOn(BgpSessionRecord, 'listPaginated').mockResolvedValue({
        data: [],
        meta: { ...meta, totalItems: 0, totalPages: 0 },
      });

      const result = await new BgpSessionService().list({ page: 1 });

      expect(result).toEqual({ data: [], meta: { ...meta, totalItems: 0, totalPages: 0 } });
    });
  });
});
