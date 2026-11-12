import type { Device, PowerOutlet } from '@repo/database';
import { createPaginationConfig, type ModelFieldPaths } from '@repo/database/pagination';
import { PORT_PILL_FIELDS } from '@repo/device-domain';

type PowerOutletField = ModelFieldPaths<PowerOutlet, { device: Device }>;

export const powerOutletPaginationConfig = createPaginationConfig<PowerOutletField>({
  searchableFields: ['name', 'description', 'device.name'],
  filterFields: {
    deviceId: 'deviceId',
    zoneId: 'device.zoneId',
    deviceRole: 'device.role',
    type: 'type',
    feedLegPhase: 'feedLegPhase',
    powerPortId: 'powerPortId',
  },
  sortableFields: {
    name: 'name',
    type: 'type',
    feedLegPhase: 'feedLegPhase',
    createdAt: 'createdAt',
    updatedAt: 'updatedAt',
  },
  defaultSort: [{ field: 'name', direction: 'asc' }],
  defaultPageSize: 50,
  advancedFilterFields: { ...PORT_PILL_FIELDS, feedLegPhase: { prismaField: 'feedLegPhase', type: 'enum' } },
});
