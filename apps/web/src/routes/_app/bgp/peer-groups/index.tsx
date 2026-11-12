import type { BgpPeerGroup } from '@repo/api-client';
import { ListingTabs } from '@repo/domain-ui/components/listing-tabs';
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
import { tsr } from '~/lib/api';
import { BGP_GROUP_TABS } from '~/lib/listing-tabs';

const PeerGroupIcon = entityIcon('peerGroup');

const columns: ServerColumnDef<BgpPeerGroup>[] = [
  {
    id: 'name',
    accessorKey: 'name',
    header: 'Name',
    sortField: 'name',
    size: 260,
    cell: ({ row }) => <EntityChip kind="peerGroup" id={row.original.id} label={row.original.name} />,
  },
  {
    id: 'description',
    accessorKey: 'description',
    header: 'Description',
    cell: ({ row }) => row.original.description || <EmptyCell />,
  },
  { id: 'sessionCount', accessorKey: 'sessionCount', header: 'Sessions', size: 100, breakpoint: 'tablet' },
];

export const Route = createFileRoute('/_app/bgp/peer-groups/')({
  component: BgpPeerGroupsPage,
});

function BgpPeerGroupsPage() {
  useDocumentTitle('BGP Peer Groups');
  const table = useServerTable<BgpPeerGroup>({ name: 'bgp-peer-groups', columns });

  const { data, isPending, isLoading, isFetching } = tsr.listBgpPeerGroups.useQuery({
    queryKey: ['bgp-peer-groups', table.query],
    queryData: { query: table.query },
    placeholderData: keepPreviousData,
  });

  const rows = data?.status === 200 ? data.body.data : [];
  const meta = data?.status === 200 ? data.body.meta : undefined;
  const isBlankSlate = !isLoading && !isFetching && meta?.totalItems === 0 && !table.search;

  const createButton = (
    <ButtonLink to="/bgp/peer-groups/create">
      <Plus className="mr-2 h-4 w-4" />
      Create Peer Group
    </ButtonLink>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="BGP Peer Groups"
        description="Session templates: peers that share one policy are grouped together."
        actions={createButton}
      >
        <ListingTabs tabs={BGP_GROUP_TABS} />
      </PageHeader>
      {isBlankSlate ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <PeerGroupIcon className="text-text-muted mb-4 h-12 w-12" />
            <h3 className="mb-2 text-lg font-semibold">No peer groups yet</h3>
            <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
              Create a group once and attach every session that shares its upstream policy.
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
              searchPlaceholder="Search peer groups..."
              searchLabel="Search peer groups"
              searchableFields={['Name', 'Description']}
              emptyMessage="No peer groups found"
              onRowClick={(row) => table.openPanel(row.id)}
            />
          </CardContent>
        </Card>
      )}
      <EntityPanel
        kind="peerGroup"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(rows, delta)}
      />
    </div>
  );
}
