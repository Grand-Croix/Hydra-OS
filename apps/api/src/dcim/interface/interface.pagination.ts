import type { Device, Interface } from '@repo/database';
import { createPaginationConfig, type ModelFieldPaths } from '@repo/database/pagination';
import { INTERFACE_PILL_FIELDS } from '@repo/device-domain';

type InterfaceField = ModelFieldPaths<Interface, { device: Device }>;

export const interfacePaginationConfig = createPaginationConfig<InterfaceField>({
  searchableFields: [
    'name',
    'macAddress',
    'description',
    'guid',
    'lldpNeighborName',
    'lldpNeighborMgmtIp',
    'device.name',
  ],
  filterFields: {
    deviceId: 'deviceId',
    zoneId: 'device.zoneId',
    deviceRole: 'device.role',
    deviceModelId: 'device.deviceModelId',
    type: 'type',
    enabled: 'enabled',
    linkType: 'linkType',
    mgmtOnly: 'mgmtOnly',
  },
  sortableFields: {
    name: 'name',
    type: 'type',
    enabled: 'enabled',
    mtu: 'mtu',
    speed: 'speed',
    createdAt: 'createdAt',
    updatedAt: 'updatedAt',
  },
  defaultSort: [{ field: 'name', direction: 'asc' }],
  defaultPageSize: 50,
  advancedFilterFields: INTERFACE_PILL_FIELDS,
});
