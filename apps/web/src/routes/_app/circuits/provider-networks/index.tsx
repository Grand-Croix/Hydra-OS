import type { ProviderNetwork } from '@repo/api-client';
import { ListingTabs } from '@repo/domain-ui/components/listing-tabs';
import { CIRCUIT_GROUP_TABS } from '~/lib/listing-tabs';

import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { ButtonLink } from '@repo/ui/components/button-link';
import { Card, CardContent } from '@repo/ui/components/card';
import { PageHeader } from '@repo/ui/components/page-header';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import type { FilterFieldConfig } from '@repo/ui/hooks/use-filters';

import { keepPreviousData } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useMemo } from 'react';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip, entityIcon } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { useIsInstanceOperator } from '~/hooks/use-is-instance-operator';
import { tsr } from '~/lib/api';

const ProviderNetworkIcon = entityIcon('providerNetwork');

const columns: ServerColumnDef<ProviderNetwork>[] = [
  {
    id: 'name',
    accessorKey: 'name',
    header: 'Name',
    sortField: 'name',
    size: 240,
    cell: ({ row }) => <EntityChip kind="providerNetwork" id={row.original.id} label={row.original.name} />,
  },
  {
    id: 'provider',
    header: 'Provider',
    size: 200,
    cell: ({ row }) => <EntityChip kind="provider" id={row.original.provider.id} label={row.original.provider.name} />,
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

export const Route = createFileRoute('/_app/circuits/provider-networks/')({
  component: ProviderNetworksPage,
});

function useProviderFilterFields(): FilterFieldConfig[] {
  const { data } = tsr.listProviders.useQuery({
    queryKey: ['providers', 'filter-options'],
    queryData: { query: { pageSize: 100 } },
  });
  return useMemo(
    () => [
      {
        field: 'provider',
        label: 'Provider',
        type: 'enum',
        options: data?.status === 200 ? data.body.data.map((provider) => provider.name) : [],
      },
    ],
    [data],
  );
}

function ProviderNetworksPage() {
  useDocumentTitle('Provider Networks');
  const filterFields = useProviderFilterFields();
  const table = useServerTable<ProviderNetwork>({ name: 'provider-networks', columns, filterFields });
  const { isInstanceOperator } = useIsInstanceOperator();

  const { data, isPending, isLoading, isFetching } = tsr.listProviderNetworks.useQuery({
    queryKey: ['provider-networks', table.query],
    queryData: { query: table.query },
    placeholderData: keepPreviousData,
  });

  const rows = data?.status === 200 ? data.body.data : [];
  const meta = data?.status === 200 ? data.body.meta : undefined;
  const isBlankSlate =
    !isLoading && !isFetching && meta?.totalItems === 0 && !table.search && table.activeFilters.length === 0;

  const createButton = isInstanceOperator && (
    <ButtonLink to="/circuits/provider-networks/create">
      <Plus className="mr-2 h-4 w-4" />
      Create Provider Network
    </ButtonLink>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Provider Networks"
        description="Networks a provider operates, where a circuit side can end instead of a zone."
        actions={createButton}
      >
        <ListingTabs tabs={CIRCUIT_GROUP_TABS} />
      </PageHeader>
      {isBlankSlate ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <ProviderNetworkIcon className="text-text-muted mb-4 h-12 w-12" />
            <h3 className="mb-2 text-lg font-semibold">No provider networks yet</h3>
            <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
              Record a provider&apos;s network, such as an MPLS backbone or an exchange, to end circuits on it.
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
              searchPlaceholder="Search by name or description..."
              searchLabel="Search provider networks"
              searchableFields={['Name', 'Description']}
              emptyMessage="No provider networks found"
              onRowClick={(row) => table.openPanel(row.id)}
            />
          </CardContent>
        </Card>
      )}
      <EntityPanel
        kind="providerNetwork"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(rows, delta)}
      />
    </div>
  );
}
