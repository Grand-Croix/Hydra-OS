import type { Provider } from '@repo/api-client';
import { ListingTabs } from '@repo/domain-ui/components/listing-tabs';
import { CIRCUIT_GROUP_TABS } from '~/lib/listing-tabs';

import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { ButtonLink } from '@repo/ui/components/button-link';
import { Card, CardContent } from '@repo/ui/components/card';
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

const ProviderIcon = entityIcon('provider');

const columns: ServerColumnDef<Provider>[] = [
  {
    id: 'name',
    accessorKey: 'name',
    header: 'Name',
    sortField: 'name',
    size: 220,
    cell: ({ row }) => <EntityChip kind="provider" id={row.original.id} label={row.original.name} />,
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
  {
    id: 'networkCount',
    accessorKey: 'networkCount',
    header: 'Networks',
    size: 100,
    breakpoint: 'tablet',
  },
];

export const Route = createFileRoute('/_app/circuits/providers/')({
  component: ProvidersPage,
});

function ProvidersPage() {
  useDocumentTitle('Providers');
  const table = useServerTable<Provider>({ name: 'providers', columns });
  const { isInstanceOperator } = useIsInstanceOperator();

  const { data, isPending, isLoading, isFetching } = tsr.listProviders.useQuery({
    queryKey: ['providers', table.query],
    queryData: { query: table.query },
    placeholderData: keepPreviousData,
  });

  const rows = data?.status === 200 ? data.body.data : [];
  const meta = data?.status === 200 ? data.body.meta : undefined;
  const isBlankSlate = !isLoading && !isFetching && meta?.totalItems === 0 && !table.search;

  const createButton = isInstanceOperator && (
    <ButtonLink to="/circuits/providers/create">
      <Plus className="mr-2 h-4 w-4" />
      Create Provider
    </ButtonLink>
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Providers" description="Carriers and networks that supply circuits." actions={createButton}>
        <ListingTabs tabs={CIRCUIT_GROUP_TABS} />
      </PageHeader>
      {isBlankSlate ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <ProviderIcon className="text-text-muted mb-4 h-12 w-12" />
            <h3 className="mb-2 text-lg font-semibold">No providers yet</h3>
            <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
              Every circuit belongs to a provider; create the first one to start recording circuits.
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
              searchPlaceholder="Search providers..."
              searchLabel="Search providers"
              searchableFields={['Name', 'Slug']}
              emptyMessage="No providers found"
              onRowClick={(row) => table.openPanel(row.id)}
            />
          </CardContent>
        </Card>
      )}
      <EntityPanel
        kind="provider"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(rows, delta)}
      />
    </div>
  );
}
