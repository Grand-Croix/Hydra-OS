import type { BgpPeerGroup } from '@repo/api-client';
import { nameSummary } from 'src/common/summary-select';
import type { BgpPeerGroupRecord } from './bgp-peer-group.record';

export class BgpPeerGroupPresenter {
  static toResponse(record: BgpPeerGroupRecord): BgpPeerGroup {
    const data = record.data;
    return {
      id: data.id,
      name: data.name,
      description: data.description,
      organizationId: data.organizationId,
      organization: nameSummary(data.organization),
      sessionCount: data._count.sessions,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  }
}
