import { IpRangeStatusSchema, type IpRange, type IpRangeListQuery } from '@repo/api-client';
import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import { TagChips } from '@repo/domain-ui/components/tag-chips';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { Card, CardContent } from '@repo/ui/components/card';
import type { FilterFieldConfig } from '@repo/ui/hooks/use-filters';
import { ipRangeLabel, ipRangeUtilization } from '@repo/utils';
import { keepPreviousData } from '@tanstack/react-query';
import { useMemo, type ReactNode } from 'react';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { SummaryChip } from '~/components/summary-chips';
import { TableTagFilter, useTagIdParam } from '~/components/tag-filter';
import { IpamStatusBadge } from '~/components/vlans/vlan-cells';
import { tsr } from '~/lib/api';

const RANGE_COLUMNS: ServerColumnDef<IpRange>[] = [
  {
    id: 'range',
    header: 'Range',
    sortField: 'start',
    size: 280,
    cell: ({ row }) => <EntityChip kind="ipRange" id={row.original.id} label={ipRangeLabel(row.original)} />,
  },
  {
    id: 'prefix',
    header: 'Prefix',
    size: 180,
    cell: ({ row }) => <EntityChip kind="prefix" id={row.original.prefix.id} label={row.original.prefix.prefix} />,
  },
  {
    id: 'vrf',
    header: 'VRF',
    size: 150,
    breakpoint: 'tablet',
    cell: ({ row }) => <SummaryChip kind="vrf" summary={row.original.vrf} />,
  },
  {
    id: 'zone',
    header: 'Zone',
    size: 150,
    breakpoint: 'tablet',
    cell: ({ row }) => <SummaryChip kind="zone" summary={row.original.zone} />,
  },
  {
    id: 'status',
    accessorKey: 'status',
    header: 'Status',
    sortField: 'status',
    size: 120,
    cell: ({ row }) => <IpamStatusBadge status={row.original.status} />,
  },
  {
    id: 'role',
    header: 'Role',
    size: 150,
    breakpoint: 'desktop',
    cell: ({ row }) => <SummaryChip kind="ipamRole" summary={row.original.role} />,
  },
  {
    id: 'utilization',
    header: 'Utilization',
    size: 170,
    breakpoint: 'desktop',
    cell: ({ row }) => ipRangeUtilization(row.original) ?? <EmptyCell />,
  },
  {
    id: 'purpose',
    accessorKey: 'purpose',
    header: 'Purpose',
    breakpoint: 'desktop',
    cell: ({ row }) => row.original.purpose || <EmptyCell />,
  },
  {
    id: 'tags',
    header: 'Tags',
    size: 160,
    breakpoint: 'desktop',
    cell: ({ row }) => <TagChips tags={row.original.tags} />,
  },
];

const OPTION_QUERY = { query: { pageSize: 100 } };

function useIpRangeFilterFields(hide: string | undefined): FilterFieldConfig[] {
  const vrfs = tsr.listVrfs.useQuery({ queryKey: ['vrfs', 'filter-options'], queryData: OPTION_QUERY });
  const zones = tsr.getZones.useQuery({ queryKey: ['zones', 'filter-options'], queryData: OPTION_QUERY });
  const roles = tsr.listIpamRoles.useQuery({ queryKey: ['ipam-roles', 'filter-options'], queryData: OPTION_QUERY });
  return useMemo(() => {
    const fields: FilterFieldConfig[] = [
      { field: 'prefix', label: 'Prefix', type: 'string' },
      { field: 'vrf', label: 'VRF', type: 'enum', options: vrfs.data?.body.data.map((row) => row.name) },
      { field: 'zone', label: 'Zone', type: 'enum', options: zones.data?.body.data.map((row) => row.name) },
      { field: 'role', label: 'Role', type: 'enum', options: roles.data?.body.data.map((row) => row.name) },
      { field: 'status', label: 'Status', type: 'enum', options: [...IpRangeStatusSchema.options] },
    ];
    return fields.filter((field) => field.field !== hide);
  }, [vrfs.data, zones.data, roles.data, hide]);
}

type IpRangeFilter = Pick<IpRangeListQuery, 'prefixId' | 'roleId'>;

interface IpRangeTableProps {
  /** Column-visibility storage key; one per host page. */
  name: string;
  filter?: IpRangeFilter;
  /** Column the host page already stands for, dropped from the table. */
  hide?: string;
  /** `CardHeader` for tab hosts; the list page leaves the table as the card's only content. */
  header?: ReactNode;
  /** Replaces the card when the unfiltered list is empty. */
  blankSlate?: ReactNode;
  emptyMessage?: string;
}

export function IpRangeTable({
  name,
  filter = {},
  hide,
  header,
  blankSlate,
  emptyMessage = 'No IP ranges found',
}: IpRangeTableProps) {
  const columns = useMemo(() => RANGE_COLUMNS.filter((column) => column.id !== hide), [hide]);
  const filterFields = useIpRangeFilterFields(hide);
  const table = useServerTable<IpRange>({ name, columns, filterFields });
  const tagId = useTagIdParam();

  const { data, isPending, isLoading, isFetching } = tsr.listIpRanges.useQuery({
    queryKey: ['ip-ranges', filter, table.query, tagId],
    queryData: { query: { ...table.query, ...filter, tagId: tagId.length ? tagId : undefined } },
    placeholderData: keepPreviousData,
  });

  const rows = data?.status === 200 ? data.body.data : [];
  const meta = data?.status === 200 ? data.body.meta : undefined;
  const hasFilters = Boolean(table.search) || table.activeFilters.length > 0 || tagId.length > 0;
  const isBlankSlate = blankSlate && !isLoading && !isFetching && rows.length === 0 && !hasFilters;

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
              searchPlaceholder="Search by start, end or purpose..."
              searchLabel="Search IP ranges"
              searchableFields={['Start', 'End', 'Purpose']}
              emptyMessage={emptyMessage}
              toolbar={<TableTagFilter objectType="IP_RANGE" updateSearch={table.updateSearch} />}
              onRowClick={(row) => table.openPanel(row.id)}
            />
          </CardContent>
        </Card>
      )}
      <EntityPanel
        kind="ipRange"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(rows, delta)}
      />
    </>
  );
}
