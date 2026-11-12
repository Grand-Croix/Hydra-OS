import type { ConsolePort, Device } from '@repo/database';
import { createPaginationConfig, type ModelFieldPaths } from '@repo/database/pagination';
import { PORT_PILL_FIELDS } from '@repo/device-domain';

type ConsolePortField = ModelFieldPaths<ConsolePort, { device: Device }>;

export const consolePortPaginationConfig = createPaginationConfig<ConsolePortField>({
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
    speed: 'speed',
    createdAt: 'createdAt',
    updatedAt: 'updatedAt',
  },
  defaultSort: [{ field: 'name', direction: 'asc' }],
  defaultPageSize: 50,
  advancedFilterFields: PORT_PILL_FIELDS,
});
