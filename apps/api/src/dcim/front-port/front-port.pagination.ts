import type { Device, FrontPort } from '@repo/database';
import { createPaginationConfig, type ModelFieldPaths } from '@repo/database/pagination';
import { PORT_PILL_FIELDS } from '@repo/device-domain';

type FrontPortField = ModelFieldPaths<FrontPort, { device: Device }>;

export const frontPortPaginationConfig = createPaginationConfig<FrontPortField>({
  searchableFields: ['name', 'description', 'device.name'],
  filterFields: {
    deviceId: 'deviceId',
    zoneId: 'device.zoneId',
    deviceRole: 'device.role',
    rearPortId: 'rearPortId',
    type: 'type',
  },
  sortableFields: {
    name: 'name',
    type: 'type',
    rearPortPosition: 'rearPortPosition',
    createdAt: 'createdAt',
    updatedAt: 'updatedAt',
  },
  defaultSort: [{ field: 'name', direction: 'asc' }],
  defaultPageSize: 50,
  advancedFilterFields: PORT_PILL_FIELDS,
});
