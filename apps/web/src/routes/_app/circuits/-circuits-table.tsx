import { CircuitStatusSchema, type Circuit } from '@repo/api-client';
import { circuitRateLabel, CircuitStatusBadge, CircuitTypeBadge } from '@repo/domain-ui/components/circuit-badges';
import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import { TagChips } from '@repo/domain-ui/components/tag-chips';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import type { FilterFieldConfig } from '@repo/ui/hooks/use-filters';
import { formatShortDate, uniqueNames } from '@repo/utils';
import { keepPreviousData } from '@tanstack/react-query';
import { useMemo, type ReactNode } from 'react';

import { EmptyCell } from '~/components/empty-cell';
import { EntityChip, entityIcon } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { TableTagFilter, useTagIdParam } from '~/components/tag-filter';
import { tsr } from '~/lib/api';
import { TerminationEndpoint, terminationOn } from './-circuit-cells';

const OPTION_QUERY = { query: { pageSize: 100 } };
const CircuitIcon = entityIcon('circuit');

const allColumns: ServerColumnDef<Circuit>[] = [
  {
    id: 'cid',
    accessorKey: 'cid',
    header: 'CID',
    sortField: 'cid',
    size: 280,
    enableHiding: false,
    cell: ({ row }) => <EntityChip kind="circuit" id={row.original.id} label={row.original.cid} />,
  },
  {
    id: 'provider',
    header: 'Provider',
    size: 180,
    cell: ({ row }) => <EntityChip kind="provider" id={row.original.provider.id} label={row.original.provider.name} />,
  },
  {
    id: 'type',
    header: 'Type',
    size: 160,
    cell: ({ row }) => <CircuitTypeBadge name={row.original.circuitType.name} color={row.original.circuitType.color} />,
  },
  {
    id: 'status',
    accessorKey: 'status',
    header: 'Status',
    sortField: 'status',
    size: 130,
    cell: ({ row }) => <CircuitStatusBadge status={row.original.status} />,
  },
  {
    id: 'aSide',
    header: 'A side',
    size: 200,
    cell: ({ row }) => <TerminationEndpoint termination={terminationOn(row.original, 'A')} />,
  },
  {
    id: 'zSide',
    header: 'Z side',
    size: 200,
    cell: ({ row }) => <TerminationEndpoint termination={terminationOn(row.original, 'Z')} />,
  },
  {
    id: 'commitRate',
    header: 'Commit rate',
    sortField: 'commitRate',
    size: 120,
    breakpoint: 'tablet',
    cell: ({ row }) => circuitRateLabel(row.original.commitRate) ?? <EmptyCell />,
  },
  {
    id: 'description',
    accessorKey: 'description',
    header: 'Description',
    breakpoint: 'desktop',
    cell: ({ row }) => row.original.description || <EmptyCell />,
  },
  {
    id: 'installDate',
    header: 'Install date',
    sortField: 'installDate',
    defaultHidden: true,
    size: 120,
    cell: ({ row }) => (row.original.installDate ? formatShortDate(row.original.installDate) : <EmptyCell />),
  },
  {
    id: 'terminationDate',
    header: 'Termination date',
    sortField: 'terminationDate',
    defaultHidden: true,
    size: 140,
    cell: ({ row }) => (row.original.terminationDate ? formatShortDate(row.original.terminationDate) : <EmptyCell />),
  },
  {
    id: 'comments',
    accessorKey: 'comments',
    header: 'Comments',
    defaultHidden: true,
    cell: ({ row }) => row.original.comments || <EmptyCell />,
  },
  {
    id: 'tags',
    header: 'Tags',
    defaultHidden: true,
    size: 160,
    cell: ({ row }) => <TagChips tags={row.original.tags} />,
  },
];

function useCircuitFilterFields(hide: string | undefined): FilterFieldConfig[] {
  const providers = tsr.listProviders.useQuery({ queryKey: ['providers', 'filter-options'], queryData: OPTION_QUERY });
  const types = tsr.listCircuitTypes.useQuery({
    queryKey: ['circuit-types', 'filter-options'],
    queryData: OPTION_QUERY,
  });
  const networks = tsr.listProviderNetworks.useQuery({
    queryKey: ['provider-networks', 'filter-options'],
    queryData: OPTION_QUERY,
  });
  const zones = tsr.getZones.useQuery({ queryKey: ['zones', 'filter-options'], queryData: OPTION_QUERY });
  return useMemo(
    () =>
      (
        [
          { field: 'provider', label: 'Provider', type: 'enum', options: uniqueNames(providers.data?.body.data) },
          { field: 'type', label: 'Type', type: 'enum', options: uniqueNames(types.data?.body.data) },
          { field: 'status', label: 'Status', type: 'enum', options: [...CircuitStatusSchema.options] },
          { field: 'zone', label: 'Zone', type: 'enum', options: uniqueNames(zones.data?.body.data) },
          {
            field: 'providerNetwork',
            label: 'Provider network',
            type: 'enum',
            options: uniqueNames(networks.data?.body.data),
          },
          { field: 'commitRate', label: 'Commit rate', type: 'number' },
          { field: 'installDate', label: 'Install date', type: 'date' },
          { field: 'terminationDate', label: 'Termination date', type: 'date' },
        ] satisfies FilterFieldConfig[]
      ).filter((field) => field.field !== hide),
    [providers.data, types.data, networks.data, zones.data, hide],
  );
}

type CircuitsFilter = { providerId: string } | { circuitTypeId: string } | { providerNetworkId: string };

const SCOPES = [
  { key: 'providerId', hide: 'provider', description: 'Circuits this provider delivers.' },
  { key: 'circuitTypeId', hide: 'type', description: 'Circuits of this type.' },
  { key: 'providerNetworkId', hide: 'providerNetwork', description: 'Circuits with an A or Z side on this network.' },
] as const;

interface CircuitsTableProps {
  /** Scopes the table to one provider, type or provider network and drops the column and filter it stands for. */
  filter?: CircuitsFilter;
  /** Replaces the card when the unfiltered list is empty. */
  blankSlate?: ReactNode;
}

export function CircuitsTable({ filter, blankSlate }: CircuitsTableProps) {
  const scope = filter && SCOPES.find(({ key }) => key in filter);
  const hide = scope?.hide;
  const columns = useMemo(() => allColumns.filter((column) => column.id !== hide), [hide]);
  const filterFields = useCircuitFilterFields(hide);
  const table = useServerTable<Circuit>({ name: `${hide ?? 'all'}-circuits`, columns, filterFields });
  const tagId = useTagIdParam();

  const { data, isPending, isLoading, isFetching } = tsr.listCircuits.useQuery({
    queryKey: ['circuits', filter, table.query, tagId],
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
          {filter ? (
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CircuitIcon className="h-5 w-5" />
                Circuits
              </CardTitle>
              <CardDescription>{scope?.description}</CardDescription>
            </CardHeader>
          ) : null}
          <CardContent>
            <ServerDataTable
              table={table}
              data={rows}
              meta={meta}
              isPending={isPending}
              isFetching={isFetching && !isLoading}
              searchPlaceholder="Search by CID or description..."
              searchLabel="Search circuits"
              searchableFields={['CID', 'Description']}
              emptyMessage="No circuits found"
              toolbar={<TableTagFilter objectType="CIRCUIT" updateSearch={table.updateSearch} />}
              onRowClick={(row) => table.openPanel(row.id)}
            />
          </CardContent>
        </Card>
      )}
      <EntityPanel
        kind="circuit"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(rows, delta)}
      />
    </>
  );
}
