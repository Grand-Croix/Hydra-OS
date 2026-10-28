import type { PrefixListListItem } from '@repo/api-client';
import { PrefixListFamilySchema } from '@repo/api-client';
import { BGP_FAMILY_OPTIONS, PrefixListFamilyBadge } from '@repo/domain-ui/components/bgp-badges';
import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { ButtonLink } from '@repo/ui/components/button-link';
import { Card, CardContent } from '@repo/ui/components/card';
import { Combobox } from '@repo/ui/components/combobox';
import { PageHeader } from '@repo/ui/components/page-header';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { keepPreviousData } from '@tanstack/react-query';
import { createFileRoute, useLocation } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip, entityIcon } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { tsr } from '~/lib/api';

const PrefixListIcon = entityIcon('prefixList');
const ALL_FAMILIES = 'all';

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
  const table = useServerTable<PrefixListListItem>({ name: 'prefix-lists', columns });
  const search: Record<string, unknown> = useLocation().search;
  const family = PrefixListFamilySchema.safeParse(search.family).data;

  const { data, isPending, isLoading, isFetching } = tsr.listPrefixLists.useQuery({
    queryKey: ['prefix-lists', table.query, family],
    queryData: { query: { ...table.query, family } },
    placeholderData: keepPreviousData,
  });

  const rows = data?.status === 200 ? data.body.data : [];
  const meta = data?.status === 200 ? data.body.meta : undefined;
  const isBlankSlate = !isLoading && !isFetching && rows.length === 0 && !table.search && !family;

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
      />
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
              toolbar={
                <Combobox
                  options={[{ value: ALL_FAMILIES, label: 'All families' }, ...BGP_FAMILY_OPTIONS]}
                  value={family ?? ALL_FAMILIES}
                  setValue={(value) =>
                    table.updateSearch((prev) => ({
                      ...prev,
                      family: value && value !== ALL_FAMILIES ? value : undefined,
                      page: undefined,
                    }))
                  }
                  placeholder="Family"
                  triggerClassName="w-[160px]"
                  hideIcon
                />
              }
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
