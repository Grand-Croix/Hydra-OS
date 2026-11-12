import type { Manufacturer } from '@repo/api-client';
import { ListingTabs } from '@repo/domain-ui/components/listing-tabs';
import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { Card, CardContent } from '@repo/ui/components/card';
import { PageHeader } from '@repo/ui/components/page-header';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { keepPreviousData } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip, entityIcon } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { PermissionButtonLink } from '~/components/permission-button-link';
import { tsr } from '~/lib/api';
import { DEVICE_MODEL_GROUP_TABS } from '~/lib/listing-tabs';

const ManufacturerIcon = entityIcon('manufacturer');

const columns: ServerColumnDef<Manufacturer>[] = [
  {
    id: 'name',
    accessorKey: 'name',
    header: 'Name',
    sortField: 'name',
    size: 220,
    cell: ({ row }) => <EntityChip kind="manufacturer" id={row.original.id} label={row.original.name} />,
  },
  {
    id: 'description',
    accessorKey: 'description',
    header: 'Description',
    cell: ({ row }) => row.original.description || <EmptyCell />,
  },
  {
    id: 'deviceModelCount',
    accessorKey: 'deviceModelCount',
    header: 'Device models',
    size: 130,
    breakpoint: 'tablet',
  },
  {
    id: 'slug',
    accessorKey: 'slug',
    header: 'Slug',
    sortField: 'slug',
    size: 160,
    breakpoint: 'desktop',
    defaultHidden: true,
    cell: ({ row }) => row.original.slug || <EmptyCell />,
  },
];

export const Route = createFileRoute('/_app/manufacturers/')({
  component: ManufacturersPage,
});

function ManufacturersPage() {
  useDocumentTitle('Manufacturers');
  const table = useServerTable<Manufacturer>({ name: 'manufacturers', columns });

  const { data, isPending, isLoading, isFetching } = tsr.listManufacturers.useQuery({
    queryKey: ['manufacturers', table.query],
    queryData: { query: table.query },
    placeholderData: keepPreviousData,
  });

  const rows = data?.status === 200 ? data.body.data : [];
  const meta = data?.status === 200 ? data.body.meta : undefined;
  const isBlankSlate = !isLoading && !isFetching && meta?.totalItems === 0 && !table.search;

  const createButton = (
    <PermissionButtonLink resource="manufacturer" action="create" to="/manufacturers/create">
      <Plus className="mr-2 h-4 w-4" />
      Create Manufacturer
    </PermissionButtonLink>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Manufacturers"
        description="Hardware vendors referenced by device models."
        actions={createButton}
      >
        <ListingTabs tabs={DEVICE_MODEL_GROUP_TABS} />
      </PageHeader>
      {isBlankSlate ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <ManufacturerIcon className="text-text-muted mb-4 h-12 w-12" />
            <h3 className="mb-2 text-lg font-semibold">No manufacturers yet</h3>
            <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
              Device models name their manufacturer; create the vendor here to give that name a page.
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
              searchPlaceholder="Search manufacturers..."
              searchLabel="Search manufacturers"
              searchableFields={['Name', 'Slug', 'Description']}
              emptyMessage="No manufacturers found"
              onRowClick={(row) => table.openPanel(row.id)}
            />
          </CardContent>
        </Card>
      )}
      <EntityPanel
        kind="manufacturer"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(rows, delta)}
      />
    </div>
  );
}
