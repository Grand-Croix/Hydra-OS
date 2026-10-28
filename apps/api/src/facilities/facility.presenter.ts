import type { Facility, FacilityDetail } from '@repo/api-client';
import { toSupportContact } from 'src/common/support-contact.select';
import type { FacilityRecord } from './facility.record';

export class FacilityPresenter {
  static toResponse(record: FacilityRecord): Facility {
    const data = record.data;
    return {
      id: data.id,
      name: data.name,
      operator: data.operator,
      website: data.website,
      notes: data.notes,
      colocationCount: data._count?.colocations ?? 0,
      contactCount: data._count?.contacts ?? 0,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  }

  static toDetailResponse(record: FacilityRecord): FacilityDetail {
    return { ...this.toResponse(record), contacts: (record.data.contacts ?? []).map(toSupportContact) };
  }
}
