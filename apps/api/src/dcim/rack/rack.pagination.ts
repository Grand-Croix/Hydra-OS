import type { DcimRackRole, Rack, Zone } from '@repo/database';
import { createPaginationConfig, type ModelFieldPaths } from '@repo/database/pagination';

type RackField = ModelFieldPaths<Rack, { role: DcimRackRole; zone: Zone }>;

export const rackPaginationConfig = createPaginationConfig<RackField>({
  searchableFields: ['name', 'facilityId', 'description', 'serial', 'assetTag'],
  filterFields: {
    zoneId: 'zoneId',
    status: 'status',
    roleId: 'roleId',
    organizationId: 'organizationId',
  },
  sortableFields: {
    name: 'name',
    zone: 'zone.name',
    facilityId: 'facilityId',
    status: 'status',
    role: 'role.name',
    heightU: 'heightU',
    createdAt: 'createdAt',
    updatedAt: 'updatedAt',
  },
  defaultSort: [
    { field: 'zone', direction: 'asc' },
    { field: 'name', direction: 'asc' },
    { field: 'id', direction: 'asc' },
  ],
  defaultPageSize: 50,
  advancedFilterFields: {
    zone: { prismaField: 'zone.name', type: 'string' },
    status: { prismaField: 'status', type: 'enum' },
    role: { prismaField: 'role.name', type: 'string', optionalRelation: true },
    heightU: { prismaField: 'heightU', type: 'number' },
  },
});
