import type { PrefixListListItem } from '@repo/api-client';
import { PrefixListFamilyValues } from '@repo/api-client';
import { PrefixListFamilyBadge } from '@repo/domain-ui/components/bgp-badges';
import { ListingTabs } from '@repo/domain-ui/components/listing-tabs';
import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import { enumFilter } from '@repo/domain-ui/filter-fields';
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

const PrefixListIcon = entityIcon('prefixList');
const filterFields = [enumFilter('family', 'Family', PrefixListFamilyValues)];

const columns: ServerColumnDef<PrefixListListItem>[] = [
  {
    id: 'name',
    accessorKey: 'name',
    header: 'Name',
    sortField: 'name',
    size: 260,
    cell: ({ row }) => <EntityChip kind="prefixList" id={row.original.id} label={row.original.name} />,
  },
  {
    id: 'family',
    accessorKey: 'family',
    header: 'Family',
    sortField: 'family',
    size: 110,
    cell: ({ row }) => (row.original.family ? <PrefixListFamilyBadge family={row.original.family} /> : <EmptyCell />),
  },
  {
    id: 'description',
    accessorKey: 'description',
    header: 'Description',
    defaultHidden: true,
    cell: ({ row }) => row.original.description || <EmptyCell />,
  },
  { id: 'ruleCount', accessorKey: 'ruleCount', header: 'Rules', size: 90 },
  { id: 'sessionCount', accessorKey: 'sessionCount', header: 'Sessions', size: 100, breakpoint: 'tablet' },
];

export const Route = createFileRoute('/_app/bgp/prefix-lists/')({
  component: PrefixListsPage,
});

function PrefixListsPage() {
  useDocumentTitle('Prefix Lists');
  const table = useServerTable<PrefixListListItem>({ name: 'prefix-lists', columns, filterFields });

  const { data, isPending, isLoading, isFetching } = tsr.listPrefixLists.useQuery({
    queryKey: ['prefix-lists', table.query],
    queryData: { query: table.query },
    placeholderData: keepPreviousData,
  });

  const rows = data?.status === 200 ? data.body.data : [];
  const meta = data?.status === 200 ? data.body.meta : undefined;
  const isBlankSlate =
    !isLoading && !isFetching && meta?.totalItems === 0 && !table.search && table.activeFilters.length === 0;

  const createButton = (
    <ButtonLink to="/bgp/prefix-lists/create">
      <Plus className="mr-2 h-4 w-4" />
      Create Prefix List
    </ButtonLink>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Prefix Lists"
        description="Ordered permit and deny rules that filter the routes a BGP session accepts or advertises."
        actions={createButton}
      >
        <ListingTabs tabs={BGP_GROUP_TABS} />
      </PageHeader>
      {isBlankSlate ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <PrefixListIcon className="text-text-muted mb-4 h-12 w-12" />
            <h3 className="mb-2 text-lg font-semibold">No prefix lists yet</h3>
            <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
              Create a list, add its rules, then attach it to a session inbound or outbound.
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
              searchPlaceholder="Search prefix lists..."
              searchLabel="Search prefix lists"
              searchableFields={['Name', 'Description']}
              emptyMessage="No prefix lists found"
              onRowClick={(row) => table.openPanel(row.id)}
            />
          </CardContent>
        </Card>
      )}
      <EntityPanel
        kind="prefixList"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(rows, delta)}
      />
    </div>
  );
}
