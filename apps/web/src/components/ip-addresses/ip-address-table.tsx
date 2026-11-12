import { IpStatusSchema, type IpAddressListQuery, type IpAddressRead } from '@repo/api-client';
import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import { TagChips } from '@repo/domain-ui/components/tag-chips';
import { enumFilter, textFilter } from '@repo/domain-ui/filter-fields';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import type { FilterFieldConfig } from '@repo/ui/hooks/use-filters';
import { keepPreviousData } from '@tanstack/react-query';
import { useMemo, type ReactNode } from 'react';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip, entityIcon } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { useVrfFilter, useZoneFilter } from '~/components/filter-fields';
import { AddressChip, DeviceChip, SummaryChip } from '~/components/summary-chips';
import { TableTagFilter, useTagIdParam } from '~/components/tag-filter';
import { IpamStatusBadge } from '~/components/vlans/vlan-cells';
import { tsr } from '~/lib/api';

const IpAddressIcon = entityIcon('ipAddress');

const IP_ADDRESS_COLUMNS: ServerColumnDef<IpAddressRead>[] = [
  {
    id: 'address',
    header: 'Address',
    sortField: 'address',
    size: 180,
    cell: ({ row }) => <EntityChip kind="ipAddress" id={row.original.id} label={row.original.address} />,
  },
  {
    id: 'vrf',
    header: 'VRF',
    size: 150,
    cell: ({ row }) => <SummaryChip kind="vrf" summary={row.original.vrf} />,
  },
  {
    id: 'zone',
    header: 'Zone',
    size: 150,
    breakpoint: 'tablet',
    cell: ({ row }) => <SummaryChip kind="zone" summary={row.original.interface?.device.zone ?? null} />,
  },
  {
    id: 'device',
    header: 'Device',
    size: 170,
    breakpoint: 'tablet',
    cell: ({ row }) => <DeviceChip summary={row.original.interface?.device ?? null} />,
  },
  {
    id: 'interface',
    header: 'Interface',
    size: 140,
    breakpoint: 'desktop',
    cell: ({ row }) => <SummaryChip kind="interface" summary={row.original.interface} />,
  },
  {
    id: 'status',
    header: 'Status',
    sortField: 'status',
    size: 120,
    cell: ({ row }) => <IpamStatusBadge status={row.original.status} />,
  },
  {
    id: 'dnsName',
    header: 'DNS name',
    sortField: 'dnsName',
    breakpoint: 'desktop',
    cell: ({ row }) => row.original.dnsName || <EmptyCell />,
  },
  {
    id: 'tags',
    header: 'Tags',
    size: 160,
    breakpoint: 'desktop',
    cell: ({ row }) => <TagChips tags={row.original.tags} />,
  },
  {
    id: 'natInside',
    header: 'NAT inside',
    size: 170,
    defaultHidden: true,
    cell: ({ row }) => <AddressChip summary={row.original.natInside} />,
  },
  {
    id: 'parentPrefix',
    header: 'Parent prefix',
    size: 170,
    defaultHidden: true,
    cell: ({ row }) => {
      const { parentPrefix } = row.original;
      return parentPrefix ? (
        <EntityChip kind="prefix" id={parentPrefix.id} label={parentPrefix.prefix} />
      ) : (
        <EmptyCell />
      );
    },
  },
  {
    id: 'organization',
    header: 'Organization',
    size: 160,
    defaultHidden: true,
    cell: ({ row }) => <SummaryChip kind="organization" summary={row.original.organization} />,
  },
];

function useIpAddressFilterFields(): FilterFieldConfig[] {
  const vrf = useVrfFilter();
  const zone = useZoneFilter();
  return useMemo(
    () => [
      vrf,
      zone,
      textFilter('device', 'Device'),
      textFilter('prefix', 'Parent prefix'),
      enumFilter('status', 'Status', IpStatusSchema.options),
    ],
    [vrf, zone],
  );
}

type IpAddressFilter = Pick<IpAddressListQuery, 'vrfId' | 'prefixId' | 'ipRangeId'>;

interface IpAddressTableProps {
  /** Column-visibility storage key; one per host page. */
  name: string;
  filter?: IpAddressFilter;
  /** Column the host page already stands for, dropped from the table. */
  hide?: string;
  /** Card description for tab hosts, which title the card; the list page leaves the table as the card's only content. */
  description?: string;
  /** Replaces the card when the unfiltered list is empty. */
  blankSlate?: ReactNode;
  emptyMessage?: string;
}

export function IpAddressTable({
  name,
  filter = {},
  hide,
  description,
  blankSlate,
  emptyMessage = 'No IP addresses found',
}: IpAddressTableProps) {
  const columns = useMemo(() => IP_ADDRESS_COLUMNS.filter((column) => column.id !== hide), [hide]);
  const filterFields = useIpAddressFilterFields();
  const table = useServerTable<IpAddressRead>({ name, columns, filterFields });
  const tagId = useTagIdParam();

  const { data, isPending, isLoading, isFetching } = tsr.listIpAddresses.useQuery({
    queryKey: ['ip-addresses', filter, table.query, tagId],
    queryData: { query: { ...table.query, ...filter, tagId: tagId.length ? tagId : undefined } },
    placeholderData: keepPreviousData,
  });

  const rows = data?.status === 200 ? data.body.data : [];
  const meta = data?.status === 200 ? data.body.meta : undefined;
  const hasFilters = Boolean(table.search) || table.activeFilters.length > 0 || tagId.length > 0;
  const isBlankSlate = blankSlate && !isLoading && !isFetching && meta?.totalItems === 0 && !hasFilters;

  return (
    <>
      {isBlankSlate ? (
        blankSlate
      ) : (
        <Card>
          {description && (
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <IpAddressIcon className="h-5 w-5" />
                IP addresses
              </CardTitle>
              <CardDescription>{description}</CardDescription>
            </CardHeader>
          )}
          <CardContent>
            <ServerDataTable
              table={table}
              data={rows}
              meta={meta}
              isPending={isPending}
              isFetching={isFetching && !isLoading}
              searchPlaceholder="Search by address or DNS name..."
              searchLabel="Search IP addresses"
              searchableFields={['Address', 'DNS name']}
              emptyMessage={emptyMessage}
              toolbar={<TableTagFilter objectType="IP_ADDRESS" updateSearch={table.updateSearch} />}
              onRowClick={(row) => table.openPanel(row.id)}
            />
          </CardContent>
        </Card>
      )}
      <EntityPanel
        kind="ipAddress"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(rows, delta)}
      />
    </>
  );
}
