import type { Asn } from '@repo/api-client';
import { asdot } from '@repo/utils';
import { nameSummary } from 'src/common/summary-select';
import type { AsnRecord } from './asn.record';

export class AsnPresenter {
  static toResponse(record: AsnRecord, sessionCount: number): Asn {
    const data = record.data;
    return {
      id: data.id,
      asn: data.asn,
      asdot: asdot(data.asn),
      description: data.description,
      organizationId: data.organizationId,
      organization: nameSummary(data.organization),
      sessionCount,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  }
}
