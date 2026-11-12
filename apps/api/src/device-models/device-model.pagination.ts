import type { DeviceModel, Manufacturer } from '@repo/database';
import { createPaginationConfig, type ModelFieldPaths } from '@repo/database/pagination';

type DeviceModelField = ModelFieldPaths<DeviceModel, { manufacturer: Manufacturer }>;

export const deviceModelPaginationConfig = createPaginationConfig<DeviceModelField>({
  searchableFields: ['manufacturer.name', 'model', 'slug'],
  filterFields: {
    manufacturerId: 'manufacturerId',
  },
  sortableFields: {
    manufacturer: 'manufacturer.name',
    model: 'model',
    formFactor: { field: 'formFactor', nullsLast: true },
    heightU: { field: 'heightU', nullsLast: true },
    maxPowerW: { field: 'maxPowerW', nullsLast: true },
    createdAt: 'createdAt',
  },
  defaultSort: [
    { field: 'manufacturer', direction: 'asc' },
    { field: 'model', direction: 'asc' },
  ],
  defaultPageSize: 50,
  advancedFilterFields: {
    manufacturer: { prismaField: 'manufacturer.name', type: 'string' },
    formFactor: { prismaField: 'formFactor', type: 'string' },
  },
});
