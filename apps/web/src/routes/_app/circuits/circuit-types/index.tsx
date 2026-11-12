import type { CircuitType } from '@repo/api-client';
import { ListingTabs } from '@repo/domain-ui/components/listing-tabs';
import { CIRCUIT_GROUP_TABS } from '~/lib/listing-tabs';

import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { ButtonLink } from '@repo/ui/components/button-link';
import { Card, CardContent } from '@repo/ui/components/card';
import { ColorSwatch } from '@repo/ui/components/color-swatch';
import { PageHeader } from '@repo/ui/components/page-header';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';

import { keepPreviousData } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip, entityIcon } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { useIsInstanceOperator } from '~/hooks/use-is-instance-operator';
import { tsr } from '~/lib/api';

const CircuitTypeIcon = entityIcon('circuitType');

const columns: ServerColumnDef<CircuitType>[] = [
  {
    id: 'name',
    accessorKey: 'name',
    header: 'Name',
    sortField: 'name',
    size: 220,
    cell: ({ row }) => <EntityChip kind="circuitType" id={row.original.id} label={row.original.name} />,
  },
  {
    id: 'color',
    accessorKey: 'color',
    header: 'Color',
    size: 100,
    cell: ({ row }) => (row.original.color ? <ColorSwatch color={row.original.color} /> : <EmptyCell />),
  },
  {
    id: 'description',
    accessorKey: 'description',
    header: 'Description',
    cell: ({ row }) => row.original.description || <EmptyCell />,
  },
  {
    id: 'circuitCount',
    accessorKey: 'circuitCount',
    header: 'Circuits',
    size: 100,
    breakpoint: 'tablet',
  },
];

export const Route = createFileRoute('/_app/circuits/circuit-types/')({
  component: CircuitTypesPage,
});

function CircuitTypesPage() {
  useDocumentTitle('Circuit Types');
  const table = useServerTable<CircuitType>({ name: 'circuit-types', columns });
  const { isInstanceOperator } = useIsInstanceOperator();

  const { data, isPending, isLoading, isFetching } = tsr.listCircuitTypes.useQuery({
    queryKey: ['circuit-types', table.query],
    queryData: { query: table.query },
    placeholderData: keepPreviousData,
  });

  const rows = data?.status === 200 ? data.body.data : [];
  const meta = data?.status === 200 ? data.body.meta : undefined;
  const isBlankSlate = !isLoading && !isFetching && meta?.totalItems === 0 && !table.search;

  const createButton = isInstanceOperator && (
    <ButtonLink to="/circuits/circuit-types/create">
      <Plus className="mr-2 h-4 w-4" />
      Create Circuit Type
    </ButtonLink>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Circuit Types"
        description="Classifications for circuits, such as transit or OOB."
        actions={createButton}
      >
        <ListingTabs tabs={CIRCUIT_GROUP_TABS} />
      </PageHeader>
      {isBlankSlate ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <CircuitTypeIcon className="text-text-muted mb-4 h-12 w-12" />
            <h3 className="mb-2 text-lg font-semibold">No circuit types yet</h3>
            <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
              Every circuit needs a type; create the first one to start recording circuits.
            </p>
            {createButton}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent>
            <ServerDataTable
              table={table}
              data={rows}
              meta={meta}
              isPending={isPending}
              isFetching={isFetching && !isLoading}
              searchPlaceholder="Search circuit types..."
              searchLabel="Search circuit types"
              searchableFields={['Name', 'Slug']}
              emptyMessage="No circuit types found"
              onRowClick={(row) => table.openPanel(row.id)}
            />
          </CardContent>
        </Card>
      )}
      <EntityPanel
        kind="circuitType"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(rows, delta)}
      />
    </div>
  );
}
