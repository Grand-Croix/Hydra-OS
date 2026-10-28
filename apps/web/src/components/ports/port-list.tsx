import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import { TagChips } from '@repo/domain-ui/components/tag-chips';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { Card, CardContent } from '@repo/ui/components/card';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo, type ReactNode } from 'react';
import { CableCell, ConnectionActions, FarEndCell } from '~/components/connection-card';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { DeviceChip } from '~/components/summary-chips';
import { PortFilterBar, usePortFilters } from './port-filters';
import { PORT_KINDS, type BasePortRow, type PortKind, type PortKindConfig } from './port-kinds';

export function portColumns<Row extends BasePortRow>(
  config: PortKindConfig<Row>,
  onChanged: () => void,
): ServerColumnDef<Row>[] {
  return [
    {
      id: 'name',
      accessorKey: 'name',
      header: 'Name',
      sortField: 'name',
      size: 130,
      cell: ({ row }) => <EntityChip kind={config.entityKind} id={row.original.id} label={row.original.name} />,
    },
    {
      id: 'device',
      header: 'Device',
      size: 200,
      cell: ({ row }) => <DeviceChip summary={row.original.device} />,
    },
    ...config.columns,
    {
      id: 'cable',
      header: 'Cable',
      size: 200,
      cell: ({ row }) => <CableCell connection={row.original} />,
    },
    {
      id: 'farEnd',
      header: 'Far end',
      size: 320,
      breakpoint: 'tablet',
      cell: ({ row }) => <FarEndCell connection={row.original} />,
    },
    {
      id: 'tags',
      header: 'Tags',
      size: 120,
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
    {
      id: 'actions',
      header: '',
      size: 48,
      enableHiding: false,
      cell: ({ row }) => (
        <ConnectionActions
          port={{ type: config.terminationType, id: row.original.id, deviceId: row.original.deviceId }}
          connection={row.original}
          onChanged={onChanged}
          withTrace
        />
      ),
    },
  ];
}

interface PortListProps<K extends PortKind> {
  kind: K;
  /** Column-visibility storage key; one per host page. */
  name: string;
  /** Replaces the card when the unfiltered list is empty. */
  blankSlate?: ReactNode;
}

export function PortList<K extends PortKind>({ kind, ...props }: PortListProps<K>) {
  return <PortListView config={PORT_KINDS[kind]} {...props} />;
}

function PortListView<Row extends BasePortRow>({
  config,
  name,
  blankSlate,
}: Omit<PortListProps<PortKind>, 'kind'> & { config: PortKindConfig<Row> }) {
  const queryClient = useQueryClient();
  const filters = usePortFilters();

  const columns = useMemo(
    () => portColumns(config, () => void queryClient.invalidateQueries({ queryKey: [config.listKey] })),
    [config, queryClient],
  );
  const table = useServerTable<Row>({ name, columns });
  const { rows, meta, isPending, isLoading, isFetching } = config.useList({ ...table.query, ...filters });
  const hasFilters = Object.values(filters).some(Boolean) || Boolean(table.search);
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
              searchPlaceholder={`Search ${config.plural.toLowerCase()}...`}
              searchLabel={`Search ${config.plural.toLowerCase()}`}
              searchableFields={['Name', 'Description', 'Device']}
              emptyMessage={`No ${config.plural.toLowerCase()} found`}
              toolbar={
                <PortFilterBar
                  filters={filters}
                  updateSearch={table.updateSearch}
                  tagObjectType={config.tagObjectType}
                  typeOptions={config.typeOptions}
                  extraFilters={config.extraFilters}
                />
              }
              onRowClick={(row) => table.openPanel(row.id)}
            />
          </CardContent>
        </Card>
      )}
      <EntityPanel
        kind={config.entityKind}
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(rows, delta)}
      />
    </>
  );
}
