import type { IpamChangelogWriter } from 'src/ipam/changelog/changelog.writer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BgpSessionRecord } from '../../bgp-session/bgp-session.record';
import { AsnRecord } from '../asn.record';
import { AsnService } from '../asn.service';

const ORG = { id: 'org-1', name: 'Acme' };
const ROW = {
  id: 'asn-1',
  asn: 4_200_001_006,
  description: null,
  organizationId: ORG.id,
  organization: ORG,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
};

const record = vi.fn();
const changelog = { record } as unknown as IpamChangelogWriter;

describe('AsnService', () => {
  afterEach(() => vi.restoreAllMocks());

  it('records the update with the before and after rows, without the organization relation', async () => {
    vi.spyOn(AsnRecord, 'findByIdOrThrow').mockResolvedValue(AsnRecord.fromRow(ROW));
    vi.spyOn(AsnRecord, 'updateById').mockResolvedValue(AsnRecord.fromRow({ ...ROW, description: 'edge' }));
    vi.spyOn(BgpSessionRecord, 'countDistinctByAsnIds').mockResolvedValue(new Map());

    await new AsnService(changelog).update('asn-1', { description: 'edge' });

    const [table, pk, before, after] = record.mock.calls.at(-1) ?? [];
    expect([table, pk]).toEqual(['Asn', 'asn-1']);
    expect(before).toMatchObject({ description: null, organizationId: ORG.id });
    expect(after).toMatchObject({ description: 'edge' });
    expect(after).not.toHaveProperty('organization');
  });

  it('records a delete with no after snapshot', async () => {
    vi.spyOn(AsnRecord, 'findByIdOrThrow').mockResolvedValue(AsnRecord.fromRow(ROW));
    vi.spyOn(AsnRecord, 'deleteById').mockResolvedValue();

    await new AsnService(changelog).delete('asn-1');

    expect(record).toHaveBeenLastCalledWith('Asn', 'asn-1', expect.objectContaining({ id: 'asn-1' }), null);
  });

  it('presents each ASN with its asdot form, organization and session count', async () => {
    vi.spyOn(AsnRecord, 'listPaginated').mockResolvedValue({
      data: [AsnRecord.fromRow(ROW)],
      meta: { page: 1, pageSize: 50, totalItems: 1, totalPages: 1 },
    });
    const counts = vi.spyOn(BgpSessionRecord, 'countDistinctByAsnIds').mockResolvedValue(new Map([['asn-1', 2]]));

    const page = await new AsnService(changelog).list({ page: 1 });

    expect(counts).toHaveBeenCalledWith(['asn-1']);
    expect(page.data).toEqual([
      expect.objectContaining({ id: 'asn-1', asdot: '64086.60910', organization: ORG, sessionCount: 2 }),
    ]);
  });

  it('presents a 2-byte ASN without asdot and zero sessions', async () => {
    vi.spyOn(AsnRecord, 'findByIdOrThrow').mockResolvedValue(
      AsnRecord.fromRow({ ...ROW, asn: 65010, organizationId: null, organization: null }),
    );
    vi.spyOn(BgpSessionRecord, 'countDistinctByAsnIds').mockResolvedValue(new Map());

    await expect(new AsnService(changelog).findById('asn-1')).resolves.toMatchObject({
      asdot: null,
      organization: null,
      sessionCount: 0,
    });
  });
});
