import type { BgpSession, Device } from '@repo/database';
import { createPaginationConfig, type ModelFieldPaths } from '@repo/database/pagination';

type BgpSessionField = ModelFieldPaths<BgpSession, { device: Device }>;

export const bgpSessionPaginationConfig = createPaginationConfig<BgpSessionField>({
  searchableFields: ['name', 'description'],
  filterFields: {
    deviceId: 'deviceId',
    zoneId: 'device.zoneId',
    asnId: ['localAsnId', 'remoteAsnId'],
    peerGroupId: 'peerGroupId',
    prefixListId: ['prefixListInId', 'prefixListOutId'],
    status: 'status',
  },
  sortableFields: {
    name: 'name',
    status: 'status',
    createdAt: 'createdAt',
  },
  defaultSort: [{ field: 'name', direction: 'asc' }],
  defaultPageSize: 50,
});
