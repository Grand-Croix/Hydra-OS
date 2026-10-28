import type { Device, DeviceRackAssignment } from '@repo/database';
import { createPaginationConfig, type ModelFieldPaths } from '@repo/database/pagination';

type RackAssignmentField = ModelFieldPaths<DeviceRackAssignment, { device: Device }>;

export const rackAssignmentPaginationConfig = createPaginationConfig<RackAssignmentField>({
  searchableFields: ['device.name'],
  filterFields: {},
  sortableFields: {
    name: 'device.name',
    position: { field: 'position', nullsLast: true },
    face: 'face',
    heightU: 'heightU',
  },
  defaultSort: [
    { field: 'position', direction: 'asc' },
    { field: 'name', direction: 'asc' },
    { field: 'id', direction: 'asc' },
  ],
  defaultPageSize: 50,
});
