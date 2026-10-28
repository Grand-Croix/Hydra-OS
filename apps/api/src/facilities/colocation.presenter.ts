import type { Colocation, ColocationDetail } from '@repo/api-client';
import { toSupportContact } from 'src/common/support-contact.select';
import type { ColocationRecord } from './colocation.record';

export class ColocationPresenter {
  static toResponse(record: ColocationRecord, zoneCount: number): Colocation {
    const data = record.data;
    return {
      id: data.id,
      name: data.name,
      notes: data.notes,
      facility: { id: data.facility.id, name: data.facility.name },
      zoneCount,
      contactCount: data._count?.contacts ?? 0,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  }

  static toDetailResponse(record: ColocationRecord, zoneCount: number): ColocationDetail {
    return { ...this.toResponse(record, zoneCount), contacts: (record.data.contacts ?? []).map(toSupportContact) };
  }
}
