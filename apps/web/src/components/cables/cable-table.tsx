import { DcimCableStatusSchema, DcimCableTypeSchema, type DcimCable } from '@repo/api-client';
import { CableStatusBadge, TypeMismatchIcon } from '@repo/domain-ui/components/cable-badges';
import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import { TagChips } from '@repo/domain-ui/components/tag-chips';
import { enumFilter, numberFilter, textFilter, yesNoFilter } from '@repo/domain-ui/filter-fields';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { Card, CardContent } from '@repo/ui/components/card';
import { ColorSwatch } from '@repo/ui/components/color-swatch';
import type { FilterFieldConfig } from '@repo/ui/hooks/use-filters';
import { cableLabel, cableLengthLabel, cableTypeLabel } from '@repo/utils';
import { keepPreviousData } from '@tanstack/react-query';
import { useMemo, type ReactNode } from 'react';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { useRackFilter, useZoneFilter } from '~/components/filter-fields';
import { TableTagFilter, useTagIdParam } from '~/components/tag-filter';
import { tsr } from '~/lib/api';
import { CableEndCell } from './cable-cells';
import { CABLES_KEY } from './use-cable';

const columns: ServerColumnDef<DcimCable>[] = [
  {
    id: 'label',
    accessorKey: 'label',
    header: 'Label',
    sortField: 'label',
    size: 180,
    enableHiding: false,
    cell: ({ row }) => (
      <span className="inline-flex items-center gap-1.5">
        <EntityChip kind="cable" id={row.original.id} label={cableLabel(row.original)} />
        {row.original.typeMismatch ? <TypeMismatchIcon /> : null}
      </span>
    ),
  },
  {
    id: 'type',
    accessorKey: 'type',
    header: 'Type',
    sortField: 'type',
    size: 110,
    cell: ({ row }) => cableTypeLabel(row.original.type) ?? <EmptyCell />,
  },
  {
    id: 'status',
    accessorKey: 'status',
    header: 'Status',
    sortField: 'status',
    size: 120,
    cell: ({ row }) => <CableStatusBadge status={row.original.status} />,
  },
  {
    id: 'aTermination',
    header: 'A side',
    size: 320,
    cell: ({ row }) => <CableEndCell end={row.original.aTermination} />,
  },
  {
    id: 'bTermination',
    header: 'B side',
    size: 320,
    cell: ({ row }) => <CableEndCell end={row.original.bTermination} />,
  },
  {
    id: 'length',
    header: 'Length',
    sortField: 'length',
    size: 90,
    breakpoint: 'desktop',
    cell: ({ row }) => cableLengthLabel(row.original) ?? <EmptyCell />,
  },
  {
    id: 'tags',
    header: 'Tags',
    size: 160,
    breakpoint: 'desktop',
    cell: ({ row }) => <TagChips tags={row.original.tags} />,
  },
  {
    id: 'color',
    header: 'Color',
    defaultHidden: true,
    size: 110,
    cell: ({ row }) => (row.original.color ? <ColorSwatch color={row.original.color} /> : <EmptyCell />),
  },
  {
    id: 'description',
    accessorKey: 'description',
    header: 'Description',
    defaultHidden: true,
    cell: ({ row }) => row.original.description || <EmptyCell />,
  },
];

function useCableFilterFields(): FilterFieldConfig[] {
  const zone = useZoneFilter();
  const rack = useRackFilter();
  return useMemo(
    () => [
      zone,
      rack,
      textFilter('device', 'Device'),
      enumFilter('type', 'Type', DcimCableTypeSchema.options),
      enumFilter('status', 'Status', DcimCableStatusSchema.options),
      numberFilter('length', 'Length'),
      yesNoFilter('unterminated', 'Unterminated'),
      yesNoFilter('typeMismatch', 'Type mismatch'),
    ],
    [zone, rack],
  );
}

/** Cables with both ends resolved; replaces the card with `blankSlate` when the unfiltered list is empty. */
export function CableTable({ blankSlate }: { blankSlate?: ReactNode }) {
  const filterFields = useCableFilterFields();
  const table = useServerTable<DcimCable>({ name: 'cables', columns, filterFields });
  const tagId = useTagIdParam();

  const { data, isPending, isLoading, isFetching } = tsr.listDcimCables.useQuery({
    queryKey: [...CABLES_KEY, table.query, tagId],
    queryData: { query: { ...table.query, tagId: tagId.length ? tagId : undefined } },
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
          <CardContent>
            <ServerDataTable
              table={table}
              data={rows}
              meta={meta}
              isPending={isPending}
              isFetching={isFetching && !isLoading}
              searchPlaceholder="Search by label, description or device..."
              searchLabel="Search cables"
              searchableFields={['Label', 'Description', 'Device on either end']}
              emptyMessage="No cables found"
              toolbar={<TableTagFilter objectType="CABLE" updateSearch={table.updateSearch} />}
              onRowClick={(row) => table.openPanel(row.id)}
            />
          </CardContent>
        </Card>
      )}
      <EntityPanel
        kind="cable"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(rows, delta)}
      />
    </>
  );
}
