import type { Device, RearPort } from '@repo/database';
import { createPaginationConfig, type ModelFieldPaths } from '@repo/database/pagination';
import { PORT_PILL_FIELDS } from '@repo/device-domain';

type RearPortField = ModelFieldPaths<RearPort, { device: Device }>;

export const rearPortPaginationConfig = createPaginationConfig<RearPortField>({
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
    positions: 'positions',
    createdAt: 'createdAt',
    updatedAt: 'updatedAt',
  },
  defaultSort: [{ field: 'name', direction: 'asc' }],
  defaultPageSize: 50,
  advancedFilterFields: PORT_PILL_FIELDS,
});
