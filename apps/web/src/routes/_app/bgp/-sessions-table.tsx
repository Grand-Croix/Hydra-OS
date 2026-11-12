import { BgpSessionStatusSchema, type BgpSession, type BgpSessionListQuery } from '@repo/api-client';
import { BgpSessionStatusBadge } from '@repo/domain-ui/components/bgp-badges';
import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import { enumFilter, numberFilter, textFilter } from '@repo/domain-ui/filter-fields';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { Card, CardContent } from '@repo/ui/components/card';
import type { FilterFieldConfig } from '@repo/ui/hooks/use-filters';
import { keepPreviousData } from '@tanstack/react-query';
import { useMemo, type ReactNode } from 'react';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { usePeerGroupFilter, useZoneFilter } from '~/components/filter-fields';
import { AddressChip, AsnChip, CircuitChip, DeviceChip, SummaryChip } from '~/components/summary-chips';
import { tsr } from '~/lib/api';

const SESSION_COLUMNS: ServerColumnDef<BgpSession>[] = [
  {
    id: 'name',
    accessorKey: 'name',
    header: 'Name',
    sortField: 'name',
    size: 200,
    cell: ({ row }) => <EntityChip kind="bgpSession" id={row.original.id} label={row.original.name} />,
  },
  {
    id: 'device',
    header: 'Device',
    size: 180,
    cell: ({ row }) => <DeviceChip summary={row.original.device} />,
  },
  {
    id: 'localAsn',
    header: 'Local ASN',
    size: 170,
    cell: ({ row }) => <AsnChip summary={row.original.localAsn} />,
  },
  {
    id: 'localAddress',
    header: 'Local IP',
    size: 170,
    breakpoint: 'tablet',
    cell: ({ row }) => <AddressChip summary={row.original.localAddress} />,
  },
  {
    id: 'remoteAsn',
    header: 'Remote ASN',
    size: 170,
    cell: ({ row }) => <AsnChip summary={row.original.remoteAsn} />,
  },
  {
    id: 'remoteAddress',
    header: 'Remote IP',
    size: 170,
    breakpoint: 'tablet',
    cell: ({ row }) => <AddressChip summary={row.original.remoteAddress} />,
  },
  {
    id: 'status',
    accessorKey: 'status',
    header: 'Status',
    sortField: 'status',
    size: 130,
    cell: ({ row }) => <BgpSessionStatusBadge status={row.original.status} />,
  },
  {
    id: 'peerGroup',
    header: 'Peer group',
    size: 180,
    breakpoint: 'desktop',
    cell: ({ row }) => <SummaryChip kind="peerGroup" summary={row.original.peerGroup} />,
  },
  {
    id: 'description',
    accessorKey: 'description',
    header: 'Description',
    defaultHidden: true,
    cell: ({ row }) => row.original.description || <EmptyCell />,
  },
  {
    id: 'prefixListIn',
    header: 'Prefix list in',
    size: 180,
    defaultHidden: true,
    cell: ({ row }) => <SummaryChip kind="prefixList" summary={row.original.prefixListIn} />,
  },
  {
    id: 'prefixListOut',
    header: 'Prefix list out',
    size: 180,
    defaultHidden: true,
    cell: ({ row }) => <SummaryChip kind="prefixList" summary={row.original.prefixListOut} />,
  },
  {
    id: 'circuit',
    header: 'Circuit',
    size: 200,
    defaultHidden: true,
    cell: ({ row }) => <CircuitChip summary={row.original.circuit} />,
  },
  {
    id: 'organization',
    header: 'Organization',
    size: 180,
    defaultHidden: true,
    cell: ({ row }) => <SummaryChip kind="organization" summary={row.original.organization} />,
  },
];

function useSessionFilterFields(hide: string | undefined): FilterFieldConfig[] {
  const zone = useZoneFilter();
  const peerGroup = usePeerGroupFilter({ enabled: hide !== 'peerGroup' });
  return useMemo(
    () =>
      [
        textFilter('device', 'Device'),
        zone,
        numberFilter('localAsn', 'Local ASN'),
        numberFilter('remoteAsn', 'Remote ASN'),
        peerGroup,
        textFilter('circuit', 'Circuit'),
        enumFilter('status', 'Status', BgpSessionStatusSchema.options),
      ].filter((field) => field.field !== hide),
    [zone, peerGroup, hide],
  );
}

type SessionFilter = Pick<
  BgpSessionListQuery,
  'deviceId' | 'zoneId' | 'asnId' | 'addressId' | 'peerGroupId' | 'prefixListId' | 'circuitId' | 'status'
>;

interface SessionsTableProps {
  /** Column-visibility storage key; one per host page. */
  name: string;
  filter?: SessionFilter;
  /** Column the host page already stands for, dropped from the table and its filter pills. */
  hide?: string;
  /** Host-specific trailing columns; pass a memoized array so the table keeps its column state. */
  extraColumns?: ServerColumnDef<BgpSession>[];
  /** `CardHeader` for tab hosts; the list page leaves the table as the card's only content. */
  header?: ReactNode;
  /** Replaces the card when the unfiltered list is empty. */
  blankSlate?: ReactNode;
  emptyMessage?: string;
}

export function SessionsTable({
  name,
  filter = {},
  hide,
  extraColumns,
  header,
  blankSlate,
  emptyMessage = 'No BGP sessions found',
}: SessionsTableProps) {
  const columns = useMemo(
    () => [...SESSION_COLUMNS.filter((column) => column.id !== hide), ...(extraColumns ?? [])],
    [hide, extraColumns],
  );
  const filterFields = useSessionFilterFields(hide);
  const table = useServerTable<BgpSession>({ name, columns, filterFields });

  const { data, isPending, isLoading, isFetching } = tsr.listBgpSessions.useQuery({
    queryKey: ['bgp-sessions', filter, table.query],
    queryData: { query: { ...table.query, ...filter } },
    placeholderData: keepPreviousData,
  });

  const rows = data?.status === 200 ? data.body.data : [];
  const meta = data?.status === 200 ? data.body.meta : undefined;
  const isBlankSlate =
    blankSlate &&
    !isLoading &&
    !isFetching &&
    meta?.totalItems === 0 &&
    !table.search &&
    table.activeFilters.length === 0;

  return (
    <>
      {isBlankSlate ? (
        blankSlate
      ) : (
        <Card>
          {header}
          <CardContent>
            <ServerDataTable
              table={table}
              data={rows}
              meta={meta}
              isPending={isPending}
              isFetching={isFetching && !isLoading}
              searchPlaceholder="Search BGP sessions..."
              searchLabel="Search BGP sessions"
              searchableFields={['Name', 'Description']}
              emptyMessage={emptyMessage}
              onRowClick={(row) => table.openPanel(row.id)}
            />
          </CardContent>
        </Card>
      )}
      <EntityPanel
        kind="bgpSession"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(rows, delta)}
      />
    </>
  );
}
