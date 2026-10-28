import type {
  IpAddress,
  IpAddressListQuery,
  IpamPrefix,
  IpRange,
  IpRangeListQuery,
  PrefixListQuery,
} from '@repo/api-client';
import { RelatedCard } from '@repo/domain-ui/components/related-card';
import { usePagination } from '@repo/domain-ui/hooks/use-pagination';
import { ipRangeLabel } from '@repo/utils';
import { keepPreviousData } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip, entityIcon } from '~/components/entity-chip';
import { tsr } from '~/lib/api';
import { IpamRoleBadge, IpamStatusBadge } from '../vlans/vlan-cells';

const prefixColumns: ColumnDef<IpamPrefix>[] = [
  {
    id: 'prefix',
    header: 'Prefix',
    size: 200,
    cell: ({ row }) => <EntityChip kind="prefix" id={row.original.id} label={row.original.prefix} />,
  },
  { id: 'status', header: 'Status', size: 120, cell: ({ row }) => <IpamStatusBadge status={row.original.status} /> },
  { id: 'role', header: 'Role', size: 130, cell: ({ row }) => <IpamRoleBadge role={row.original.role} /> },
];

const ipAddressColumns: ColumnDef<IpAddress>[] = [
  {
    id: 'address',
    header: 'Address',
    size: 200,
    cell: ({ row }) => <EntityChip kind="ipAddress" id={row.original.id} label={row.original.address} />,
  },
  { id: 'status', header: 'Status', size: 120, cell: ({ row }) => <IpamStatusBadge status={row.original.status} /> },
  { id: 'dnsName', header: 'DNS name', cell: ({ row }) => row.original.dnsName || <EmptyCell /> },
];

const ipRangeColumns: ColumnDef<IpRange>[] = [
  {
    id: 'range',
    header: 'Range',
    size: 260,
    cell: ({ row }) => <EntityChip kind="ipRange" id={row.original.id} label={ipRangeLabel(row.original)} />,
  },
  { id: 'status', header: 'Status', size: 120, cell: ({ row }) => <IpamStatusBadge status={row.original.status} /> },
  { id: 'purpose', header: 'Purpose', cell: ({ row }) => row.original.purpose || <EmptyCell /> },
];

interface CardCopy {
  description: string;
  emptyMessage: string;
}

export function PrefixesCard({
  filter,
  ...copy
}: { filter: Pick<PrefixListQuery, 'vlanId' | 'vrfId' | 'prefixRoleId'> } & CardCopy) {
  const pagination = usePagination({ defaultPageSize: 20 });
  const { page, pageSize } = pagination;
  const { data, isPending } = tsr.listPrefixes.useQuery({
    queryKey: ['prefixes', filter, page, pageSize],
    queryData: { query: { ...filter, page, pageSize } },
    placeholderData: keepPreviousData,
  });
  return (
    <RelatedCard
      icon={entityIcon('prefix')}
      title="Prefixes"
      columns={prefixColumns}
      rows={data?.body.data ?? []}
      meta={data?.body.meta}
      isPending={isPending}
      pagination={pagination}
      {...copy}
    />
  );
}

export function IpAddressesCard({
  filter,
  ...copy
}: { filter: Pick<IpAddressListQuery, 'vrfId' | 'ipRangeId' | 'prefixId'> } & CardCopy) {
  const pagination = usePagination({ defaultPageSize: 20 });
  const { page, pageSize } = pagination;
  const { data, isPending } = tsr.listIpAddresses.useQuery({
    queryKey: ['ip-addresses', filter, page, pageSize],
    queryData: { query: { ...filter, page, pageSize } },
    placeholderData: keepPreviousData,
  });
  return (
    <RelatedCard
      icon={entityIcon('ipAddress')}
      title="IP addresses"
      columns={ipAddressColumns}
      rows={data?.body.data ?? []}
      meta={data?.body.meta}
      isPending={isPending}
      pagination={pagination}
      {...copy}
    />
  );
}

export function IpRangesCard({ filter, ...copy }: { filter: Pick<IpRangeListQuery, 'vrfId' | 'roleId'> } & CardCopy) {
  const pagination = usePagination({ defaultPageSize: 20 });
  const { page, pageSize } = pagination;
  const { data, isPending } = tsr.listIpRanges.useQuery({
    queryKey: ['ip-ranges', filter, page, pageSize],
    queryData: { query: { ...filter, page, pageSize } },
    placeholderData: keepPreviousData,
  });
  return (
    <RelatedCard
      icon={entityIcon('ipRange')}
      title="IP ranges"
      columns={ipRangeColumns}
      rows={data?.body.data ?? []}
      meta={data?.body.meta}
      isPending={isPending}
      pagination={pagination}
      {...copy}
    />
  );
}
