import type { Facility } from '@repo/api-client';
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
import { useIsInstanceOperator } from '~/hooks/use-is-instance-operator';
import { tsr } from '~/lib/api';
import { ZONE_GROUP_TABS } from '~/lib/listing-tabs';
import { ExternalLink } from './-external-link';

const FacilityIcon = entityIcon('facility');

const columns: ServerColumnDef<Facility>[] = [
  {
    id: 'name',
    accessorKey: 'name',
    header: 'Name',
    sortField: 'name',
    size: 240,
    cell: ({ row }) => <EntityChip kind="facility" id={row.original.id} label={row.original.name} />,
  },
  {
    id: 'operator',
    accessorKey: 'operator',
    header: 'Operator',
    sortField: 'operator',
    cell: ({ row }) => row.original.operator || <EmptyCell />,
  },
  {
    id: 'website',
    accessorKey: 'website',
    header: 'Website',
    breakpoint: 'tablet',
    defaultHidden: true,
    cell: ({ row }) => (row.original.website ? <ExternalLink href={row.original.website} /> : <EmptyCell />),
  },
  { id: 'colocationCount', accessorKey: 'colocationCount', header: 'Colocations', size: 110, breakpoint: 'tablet' },
  { id: 'contactCount', accessorKey: 'contactCount', header: 'Contacts', size: 100, breakpoint: 'desktop' },
];

export const Route = createFileRoute('/_app/dcim/facilities/')({
  component: FacilitiesPage,
});

function FacilitiesPage() {
  useDocumentTitle('Facilities');
  const { isInstanceOperator } = useIsInstanceOperator();
  const table = useServerTable<Facility>({ name: 'dcim-facilities', columns });

  const { data, isPending, isLoading, isFetching } = tsr.listFacilities.useQuery({
    queryKey: ['facilities', table.query],
    queryData: { query: table.query },
    placeholderData: keepPreviousData,
  });

  const rows = data?.status === 200 ? data.body.data : [];
  const meta = data?.status === 200 ? data.body.meta : undefined;
  const isBlankSlate = !isLoading && !isFetching && meta?.totalItems === 0 && !table.search;

  const createButton = isInstanceOperator && (
    <ButtonLink to="/dcim/facilities/create">
      <Plus className="mr-2 h-4 w-4" />
      Create Facility
    </ButtonLink>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Facilities"
        description="Site operators and the colocations that host your zones."
        actions={createButton}
      >
        <ListingTabs tabs={ZONE_GROUP_TABS} />
      </PageHeader>
      {isBlankSlate ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <FacilityIcon className="text-text-muted mb-4 h-12 w-12" />
            <h3 className="mb-2 text-lg font-semibold">No facilities yet</h3>
            <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
              A facility is the operator umbrella; its colocations are the buildings zones attach to.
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
              searchPlaceholder="Search facilities..."
              searchLabel="Search facilities"
              searchableFields={['Name', 'Operator']}
              emptyMessage="No facilities found"
              onRowClick={(row) => table.openPanel(row.id)}
            />
          </CardContent>
        </Card>
      )}
      <EntityPanel
        kind="facility"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(rows, delta)}
      />
    </div>
  );
}
