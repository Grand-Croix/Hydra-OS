import { PrefixStatusSchema, type PrefixDetail, type PrefixListQuery } from '@repo/api-client';
import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import { TagChips } from '@repo/domain-ui/components/tag-chips';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { Card, CardContent } from '@repo/ui/components/card';
import { UtilizationBar } from '@repo/ui/components/utilization-bar';
import type { FilterFieldConfig } from '@repo/ui/hooks/use-filters';
import { keepPreviousData } from '@tanstack/react-query';
import { useMemo, type ReactNode } from 'react';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { SummaryChip } from '~/components/summary-chips';
import { TableTagFilter, useTagIdParam } from '~/components/tag-filter';
import { IpamRoleBadge, IpamStatusBadge } from '~/components/vlans/vlan-cells';
import { tsr } from '~/lib/api';

const PREFIX_COLUMNS: ServerColumnDef<PrefixDetail>[] = [
  {
    id: 'prefix',
    header: 'Prefix',
    sortField: 'prefix',
    size: 180,
    cell: ({ row }) => <EntityChip kind="prefix" id={row.original.id} label={row.original.prefix} />,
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
    size: 130,
    breakpoint: 'desktop',
    cell: ({ row }) => (row.original.role ? <IpamRoleBadge role={row.original.role} /> : <EmptyCell />),
  },
  {
    id: 'prefixRole',
    header: 'IPAM role',
    size: 150,
    breakpoint: 'desktop',
    cell: ({ row }) => <SummaryChip kind="ipamRole" summary={row.original.prefixRole} />,
  },
  {
    id: 'vlan',
    header: 'VLAN',
    size: 150,
    breakpoint: 'desktop',
    cell: ({ row }) => <SummaryChip kind="vlan" summary={row.original.vlan} />,
  },
  {
    id: 'utilization',
    header: 'Utilization',
    size: 180,
    breakpoint: 'desktop',
    cell: ({ row }) => <UtilizationBar percent={row.original.utilization.percent} />,
  },
  {
    id: 'description',
    accessorKey: 'description',
    header: 'Description',
    breakpoint: 'desktop',
    cell: ({ row }) => row.original.description || <EmptyCell />,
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

export function usePrefixFilterFields(): FilterFieldConfig[] {
  const vrfs = tsr.listVrfs.useQuery({ queryKey: ['vrfs', 'filter-options'], queryData: OPTION_QUERY });
  const zones = tsr.getZones.useQuery({ queryKey: ['zones', 'filter-options'], queryData: OPTION_QUERY });
  const roles = tsr.listIpamRoles.useQuery({ queryKey: ['ipam-roles', 'filter-options'], queryData: OPTION_QUERY });
  return useMemo(
    () => [
      { field: 'vrf', label: 'VRF', type: 'enum', options: vrfs.data?.body.data.map((row) => row.name) },
      { field: 'zone', label: 'Zone', type: 'enum', options: zones.data?.body.data.map((row) => row.name) },
      { field: 'status', label: 'Status', type: 'enum', options: [...PrefixStatusSchema.options] },
      { field: 'role', label: 'IPAM role', type: 'enum', options: roles.data?.body.data.map((row) => row.name) },
      { field: 'vlan', label: 'VLAN', type: 'string' },
    ],
    [vrfs.data, zones.data, roles.data],
  );
}

type PrefixFilter = Pick<PrefixListQuery, 'withinPrefixId'>;

interface PrefixTableProps {
  /** Column-visibility storage key; one per host page. */
  name: string;
  filter?: PrefixFilter;
  /** `CardHeader` for tab hosts; the list page leaves the table as the card's only content. */
  header?: ReactNode;
  /** Replaces the card when the unfiltered list is empty. */
  blankSlate?: ReactNode;
  emptyMessage?: string;
}

export function PrefixTable({
  name,
  filter = {},
  header,
  blankSlate,
  emptyMessage = 'No prefixes found',
}: PrefixTableProps) {
  const filterFields = usePrefixFilterFields();
  const table = useServerTable<PrefixDetail>({ name, columns: PREFIX_COLUMNS, filterFields });
  const tagId = useTagIdParam();

  const { data, isPending, isLoading, isFetching } = tsr.listPrefixes.useQuery({
    queryKey: ['prefixes', filter, table.query, tagId],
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
              searchPlaceholder="Search by prefix or description..."
              searchLabel="Search prefixes"
              searchableFields={['Prefix', 'Description']}
              emptyMessage={emptyMessage}
              toolbar={<TableTagFilter objectType="PREFIX" updateSearch={table.updateSearch} />}
              onRowClick={(row) => table.openPanel(row.id)}
            />
          </CardContent>
        </Card>
      )}
      <EntityPanel
        kind="prefix"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(rows, delta)}
      />
    </>
  );
}
