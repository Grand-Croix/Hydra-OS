import { IpamRoleSchema, VlanStatusSchema, type Vlan, type VlanListQuery } from '@repo/api-client';
import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import { TagChips } from '@repo/domain-ui/components/tag-chips';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { Card, CardContent } from '@repo/ui/components/card';
import type { FilterFieldConfig } from '@repo/ui/hooks/use-filters';
import { keepPreviousData } from '@tanstack/react-query';
import { useMemo, type ReactNode } from 'react';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { SummaryChip } from '~/components/summary-chips';
import { TableTagFilter, useTagIdParam } from '~/components/tag-filter';
import { tsr } from '~/lib/api';
import { IpamRoleBadge, IpamStatusBadge } from './vlan-cells';

/** A column the embedding page already stands for, dropped with its filter. */
type VlanParent = 'vlanGroup' | 'vrf';

const OPTION_QUERY = { query: { pageSize: 100 } };

const columns: ServerColumnDef<Vlan>[] = [
  {
    id: 'vid',
    accessorKey: 'vid',
    header: 'VID',
    sortField: 'vid',
    size: 80,
    cell: ({ row }) => <span className="font-mono">{row.original.vid}</span>,
  },
  {
    id: 'name',
    accessorKey: 'name',
    header: 'Name',
    sortField: 'name',
    size: 200,
    cell: ({ row }) => <EntityChip kind="vlan" id={row.original.id} label={row.original.name} />,
  },
  {
    id: 'zone',
    header: 'Zone',
    size: 160,
    breakpoint: 'tablet',
    cell: ({ row }) => <SummaryChip kind="zone" summary={row.original.zone} />,
  },
  {
    id: 'vlanGroup',
    header: 'Group',
    size: 160,
    breakpoint: 'tablet',
    cell: ({ row }) => <SummaryChip kind="vlanGroup" summary={row.original.vlanGroup} />,
  },
  {
    id: 'vrf',
    header: 'VRF',
    size: 160,
    breakpoint: 'desktop',
    cell: ({ row }) => <SummaryChip kind="vrf" summary={row.original.vrf} />,
  },
  {
    id: 'status',
    accessorKey: 'status',
    header: 'Status',
    sortField: 'status',
    size: 110,
    cell: ({ row }) => <IpamStatusBadge status={row.original.status} />,
  },
  {
    id: 'role',
    accessorKey: 'role',
    header: 'Role',
    size: 120,
    breakpoint: 'desktop',
    cell: ({ row }) => <IpamRoleBadge role={row.original.role} />,
  },
  {
    id: 'prefixCount',
    accessorKey: 'prefixCount',
    header: 'Prefixes',
    size: 90,
    breakpoint: 'desktop',
  },
  {
    id: 'tags',
    header: 'Tags',
    size: 160,
    breakpoint: 'desktop',
    cell: ({ row }) => <TagChips tags={row.original.tags} />,
  },
  {
    id: 'description',
    accessorKey: 'description',
    header: 'Description',
    defaultHidden: true,
    cell: ({ row }) => row.original.description || <EmptyCell />,
  },
];

function useVlanFilterFields(hide: VlanParent | undefined): FilterFieldConfig[] {
  const zones = tsr.getZones.useQuery({ queryKey: ['zones', 'filter-options'], queryData: OPTION_QUERY });
  const groups = tsr.listVlanGroups.useQuery({
    queryKey: ['vlan-groups', 'filter-options'],
    queryData: OPTION_QUERY,
    enabled: hide !== 'vlanGroup',
  });
  const vrfs = tsr.listVrfs.useQuery({
    queryKey: ['vrfs', 'filter-options'],
    queryData: OPTION_QUERY,
    enabled: hide !== 'vrf',
  });
  return useMemo(() => {
    const fields: FilterFieldConfig[] = [
      { field: 'zone', label: 'Zone', type: 'enum', options: zones.data?.body.data.map((row) => row.name) },
      { field: 'vlanGroup', label: 'Group', type: 'enum', options: groups.data?.body.data.map((row) => row.name) },
      { field: 'vrf', label: 'VRF', type: 'enum', options: vrfs.data?.body.data.map((row) => row.name) },
      { field: 'status', label: 'Status', type: 'enum', options: [...VlanStatusSchema.options] },
      { field: 'role', label: 'Role', type: 'enum', options: [...IpamRoleSchema.options] },
    ];
    return fields.filter((field) => field.field !== hide);
  }, [zones.data, groups.data, vrfs.data, hide]);
}

interface VlansTableProps {
  /** Pins the list to one group or VRF; the matching column and filter are dropped. */
  filter?: Pick<VlanListQuery, 'vlanGroupId' | 'vrfId'>;
  hide?: VlanParent;
  /** Replaces the card when the unfiltered list is empty. */
  blankSlate?: ReactNode;
}

export function VlansTable({ filter, hide, blankSlate }: VlansTableProps) {
  const tableColumns = useMemo(() => columns.filter((column) => column.id !== hide), [hide]);
  const filterFields = useVlanFilterFields(hide);
  const table = useServerTable<Vlan>({ name: `${hide ?? 'all'}-vlans`, columns: tableColumns, filterFields });
  const tagId = useTagIdParam();

  const { data, isPending, isLoading, isFetching } = tsr.listVlans.useQuery({
    queryKey: ['vlans', table.query, filter, tagId],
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
          <CardContent>
            <ServerDataTable
              table={table}
              data={rows}
              meta={meta}
              isPending={isPending}
              isFetching={isFetching && !isLoading}
              searchPlaceholder="Search by VID, name or description..."
              searchLabel="Search VLANs"
              searchableFields={['VID', 'Name', 'Description']}
              emptyMessage="No VLANs found"
              toolbar={<TableTagFilter objectType="VLAN" updateSearch={table.updateSearch} />}
              onRowClick={(row) => table.openPanel(row.id)}
            />
          </CardContent>
        </Card>
      )}
      <EntityPanel
        kind="vlan"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(rows, delta)}
      />
    </>
  );
}
