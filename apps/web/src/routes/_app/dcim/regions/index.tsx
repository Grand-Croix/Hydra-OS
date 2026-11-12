import type { DcimRegion } from '@repo/api-client';
import { ListingTabs } from '@repo/domain-ui/components/listing-tabs';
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
import { ZONE_GROUP_TABS } from '~/lib/listing-tabs';

const RegionIcon = entityIcon('region');

const columns: ServerColumnDef<DcimRegion>[] = [
  {
    id: 'name',
    accessorKey: 'name',
    header: 'Name',
    sortField: 'name',
    size: 240,
    cell: ({ row }) => (
      <span className="flex items-center gap-2">
        {row.original.color && <ColorSwatch color={row.original.color} compact />}
        <EntityChip kind="region" id={row.original.id} label={row.original.name} />
      </span>
    ),
  },
  {
    id: 'description',
    accessorKey: 'description',
    header: 'Description',
    cell: ({ row }) => row.original.description || <EmptyCell />,
  },
  { id: 'zoneCount', accessorKey: 'zoneCount', header: 'Zones', size: 90, breakpoint: 'tablet' },
  {
    id: 'priority',
    accessorKey: 'priority',
    header: 'Priority',
    sortField: 'priority',
    size: 90,
    breakpoint: 'desktop',
    defaultHidden: true,
  },
  {
    id: 'slug',
    accessorKey: 'slug',
    header: 'Slug',
    sortField: 'slug',
    size: 160,
    breakpoint: 'desktop',
    defaultHidden: true,
  },
];

export const Route = createFileRoute('/_app/dcim/regions/')({
  component: RegionsPage,
});

function RegionsPage() {
  useDocumentTitle('Regions');
  const { isInstanceOperator } = useIsInstanceOperator();
  const table = useServerTable<DcimRegion>({ name: 'dcim-regions', columns });

  const { data, isPending, isLoading, isFetching } = tsr.listRegions.useQuery({
    queryKey: ['regions', table.query],
    queryData: { query: table.query },
    placeholderData: keepPreviousData,
  });

  const rows = data?.status === 200 ? data.body.data : [];
  const meta = data?.status === 200 ? data.body.meta : undefined;
  const isBlankSlate = !isLoading && !isFetching && meta?.totalItems === 0 && !table.search;

  const createButton = isInstanceOperator && (
    <ButtonLink to="/dcim/regions/create">
      <Plus className="mr-2 h-4 w-4" />
      Create Region
    </ButtonLink>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Regions"
        description="Geographic regions zones are assigned to by their primary-address coordinates."
        actions={createButton}
      >
        <ListingTabs tabs={ZONE_GROUP_TABS} />
      </PageHeader>
      {isBlankSlate ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <RegionIcon className="text-text-muted mb-4 h-12 w-12" />
            <h3 className="mb-2 text-lg font-semibold">No regions yet</h3>
            <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
              Regions group zones by geography. Create one with a boundary to start assigning zones.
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
              searchPlaceholder="Search regions..."
              searchLabel="Search regions"
              searchableFields={['Name', 'Slug']}
              emptyMessage="No regions found"
              onRowClick={(row) => table.openPanel(row.id)}
            />
          </CardContent>
        </Card>
      )}
      <EntityPanel
        kind="region"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(rows, delta)}
      />
    </div>
  );
}
