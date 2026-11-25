import type { IpamPrefixVlanRole } from '@repo/api-client';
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
import { ADDRESSING_GROUP_TABS } from '~/lib/listing-tabs';

const RoleIcon = entityIcon('ipamRole');

const columns: ServerColumnDef<IpamPrefixVlanRole>[] = [
  {
    id: 'name',
    header: 'Name',
    sortField: 'name',
    size: 200,
    cell: ({ row }) => <EntityChip kind="ipamRole" id={row.original.id} label={row.original.name} />,
  },
  {
    id: 'slug',
    accessorKey: 'slug',
    header: 'Slug',
    sortField: 'slug',
    size: 160,
    breakpoint: 'tablet',
    cell: ({ row }) => <span className="font-mono text-sm">{row.original.slug}</span>,
  },
  { id: 'weight', accessorKey: 'weight', header: 'Weight', sortField: 'weight', size: 100, breakpoint: 'tablet' },
  {
    id: 'prefixCount',
    header: 'Prefixes',
    size: 110,
    cell: ({ row }) => <span className="tabular-nums">{row.original.prefixCount}</span>,
  },
  {
    id: 'ipRangeCount',
    header: 'IP ranges',
    size: 110,
    cell: ({ row }) => <span className="tabular-nums">{row.original.ipRangeCount}</span>,
  },
  {
    id: 'description',
    accessorKey: 'description',
    header: 'Description',
    breakpoint: 'desktop',
    cell: ({ row }) => row.original.description || <EmptyCell />,
  },
];

export const Route = createFileRoute('/_app/ipam/roles/')({
  component: IpamRolesPage,
});

function IpamRolesPage() {
  useDocumentTitle('IPAM Roles');
  const table = useServerTable<IpamPrefixVlanRole>({ name: 'ipam-roles', columns });
  const { data, isPending, isLoading, isFetching } = tsr.listIpamRoles.useQuery({
    queryKey: ['ipam-roles', table.query],
    queryData: { query: table.query },
    placeholderData: keepPreviousData,
  });
  const rows = data?.status === 200 ? data.body.data : [];
  const meta = data?.status === 200 ? data.body.meta : undefined;
  const isBlankSlate = !isLoading && !isFetching && meta?.totalItems === 0 && !table.search;

  const createButton = (
    <ButtonLink to="/ipam/roles/create">
      <Plus className="mr-2 h-4 w-4" />
      Create Role
    </ButtonLink>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="IPAM Roles"
        description="Functions a prefix or IP range serves, such as access, management or storage."
        actions={createButton}
      >
        <ListingTabs tabs={ADDRESSING_GROUP_TABS} />
      </PageHeader>
      {isBlankSlate ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <RoleIcon className="text-text-muted mb-4 h-12 w-12" />
            <h3 className="mb-2 text-lg font-semibold">No IPAM roles yet</h3>
            <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
              Roles label what a prefix or range is for and drive the netplan route metrics.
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
              searchPlaceholder="Search by name, slug or description..."
              searchLabel="Search IPAM roles"
              searchableFields={['Name', 'Slug', 'Description']}
              emptyMessage="No IPAM roles found"
              onRowClick={(row) => table.openPanel(row.id)}
            />
          </CardContent>
        </Card>
      )}
      <EntityPanel
        kind="ipamRole"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(rows, delta)}
      />
    </div>
  );
}
