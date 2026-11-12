import type { ProviderNetwork } from '@repo/api-client';
import { useUrlPanel } from '@repo/domain-ui/hooks/use-url-panel';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { DataTable } from '@repo/ui/components/data-table';
import { Skeleton } from '@repo/ui/components/skeleton';
import { createFileRoute } from '@tanstack/react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip, entityIcon } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { tsr } from '~/lib/api';

const ProviderNetworkIcon = entityIcon('providerNetwork');

const networkColumns: ColumnDef<ProviderNetwork>[] = [
  {
    id: 'name',
    accessorKey: 'name',
    header: 'Name',
    size: 240,
    cell: ({ row }) => <EntityChip kind="providerNetwork" id={row.original.id} label={row.original.name} />,
  },
  {
    id: 'description',
    accessorKey: 'description',
    header: 'Description',
    cell: ({ row }) => row.original.description || <EmptyCell />,
  },
  { id: 'circuitCount', accessorKey: 'circuitCount', header: 'Circuits', size: 100 },
];

export const Route = createFileRoute('/_app/circuits/providers/$providerId/networks')({
  staticData: { breadcrumb: 'Networks' },
  component: ProviderNetworks,
});

function ProviderNetworks() {
  const { providerId } = Route.useParams();
  const panel = useUrlPanel();
  const { data, isPending } = tsr.listProviderNetworks.useQuery({
    queryKey: ['provider-networks', { providerId }],
    queryData: { query: { providerId, pageSize: 100 } },
  });
  const rows = data?.status === 200 ? data.body.data : [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ProviderNetworkIcon className="h-5 w-5" />
          Networks
        </CardTitle>
        <CardDescription>Networks this provider operates.</CardDescription>
      </CardHeader>
      <CardContent>
        {isPending ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <DataTable
            columns={networkColumns}
            data={rows}
            emptyMessage="No provider networks"
            onRowClick={(row) => panel.openPanel(row.id)}
          />
        )}
      </CardContent>
      <EntityPanel
        kind="providerNetwork"
        id={panel.panelId}
        onClose={panel.closePanel}
        onStep={(delta) => panel.stepPanel(rows, delta)}
      />
    </Card>
  );
}
