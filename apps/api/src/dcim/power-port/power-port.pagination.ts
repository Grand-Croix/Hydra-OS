import type { Device, PowerPort } from '@repo/database';
import { createPaginationConfig, type ModelFieldPaths } from '@repo/database/pagination';
import { PORT_PILL_FIELDS } from '@repo/device-domain';

type PowerPortField = ModelFieldPaths<PowerPort, { device: Device }>;

export const powerPortPaginationConfig = createPaginationConfig<PowerPortField>({
  searchableFields: ['name', 'description', 'device.name'],
  filterFields: {
    deviceId: 'deviceId',
    zoneId: 'device.zoneId',
    deviceRole: 'device.role',
    type: 'type',
  },
  sortableFields: {
    name: 'name',
    type: 'type',
    maximumDraw: 'maximumDraw',
    allocatedDraw: 'allocatedDraw',
    createdAt: 'createdAt',
    updatedAt: 'updatedAt',
  },
  defaultSort: [{ field: 'name', direction: 'asc' }],
  defaultPageSize: 50,
  advancedFilterFields: PORT_PILL_FIELDS,
});
