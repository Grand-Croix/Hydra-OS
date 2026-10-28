import type { DcimRack, TagSummary } from '@repo/api-client';
import type { RackOccupancy } from '@repo/device-domain';
import { nameSummary } from 'src/common/summary-select';
import type { RackRecord } from './rack.record';

export class RackPresenter {
  static toResponse(record: RackRecord, tags: TagSummary[], occupancy: RackOccupancy): DcimRack {
    const data = record.data;
    return {
      id: data.id,
      name: data.name,
      facilityId: data.facilityId,
      status: data.status,
      roleId: data.roleId,
      role: nameSummary(data.role),
      heightU: data.heightU,
      startingUnit: data.startingUnit,
      description: data.description,
      serial: data.serial,
      assetTag: data.assetTag,
      zoneId: data.zoneId,
      zone: { id: data.zone.id, name: data.zone.name, region: nameSummary(data.zone.region) },
      organizationId: data.organizationId,
      organization: nameSummary(data.organization),
      ...occupancy,
      tags,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    } as DcimRack;
  }
}
