import type { IpAddressDetail } from '@repo/api-client';
import { Badge } from '@repo/ui/components/badge';
import { formatShortDate } from '@repo/utils';
import type { ColumnDef } from '@tanstack/react-table';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip } from '~/components/entity-chip';
import { DeviceChip, SummaryChip } from '~/components/summary-chips';
import { IpamStatusBadge } from '~/components/vlans/vlan-cells';

type ParentPrefix = IpAddressDetail['parentPrefixes'][number];
type PrimaryForDevice = IpAddressDetail['primaryForDevices'][number];
type Deployment = IpAddressDetail['deployments'][number];

const SLOT_LABELS: Record<PrimaryForDevice['slots'][number], string> = {
  primaryIp4: 'Primary IPv4',
  primaryIp6: 'Primary IPv6',
  oobIp: 'OOB IP',
};

export const PARENT_PREFIX_COLUMNS: ColumnDef<ParentPrefix>[] = [
  {
    id: 'prefix',
    header: 'Prefix',
    size: 200,
    cell: ({ row }) => <EntityChip kind="prefix" id={row.original.id} label={row.original.prefix} />,
  },
  { id: 'status', header: 'Status', size: 120, cell: ({ row }) => <IpamStatusBadge status={row.original.status} /> },
  { id: 'zone', header: 'Zone', cell: ({ row }) => <SummaryChip kind="zone" summary={row.original.zone} /> },
];

export const PRIMARY_FOR_DEVICE_COLUMNS: ColumnDef<PrimaryForDevice>[] = [
  { id: 'device', header: 'Device', size: 220, cell: ({ row }) => <DeviceChip summary={row.original.device} /> },
  {
    id: 'slots',
    header: 'Used as',
    cell: ({ row }) => (
      <div className="flex flex-wrap gap-1">
        {row.original.slots.map((slot) => (
          <Badge key={slot} variant="outline">
            {SLOT_LABELS[slot]}
          </Badge>
        ))}
      </div>
    ),
  },
];

export const DEPLOYMENT_COLUMNS: ColumnDef<Deployment>[] = [
  { id: 'nickname', header: 'Deployment', size: 200, cell: ({ row }) => row.original.nickname || <EmptyCell /> },
  { id: 'server', header: 'Server', size: 180, cell: ({ row }) => <DeviceChip summary={row.original.server} /> },
  {
    id: 'customer',
    header: 'Customer',
    size: 180,
    cell: ({ row }) => <SummaryChip kind="organization" summary={row.original.customer} />,
  },
  {
    id: 'side',
    header: 'Address',
    size: 100,
    cell: ({ row }) => <Badge variant="outline">{row.original.side === 'public' ? 'Public' : 'Private'}</Badge>,
  },
  { id: 'startDate', header: 'Started', size: 120, cell: ({ row }) => formatShortDate(row.original.startDate) },
  {
    id: 'endDate',
    header: 'Ended',
    size: 120,
    cell: ({ row }) => (row.original.endDate ? formatShortDate(row.original.endDate) : <EmptyCell />),
  },
];
