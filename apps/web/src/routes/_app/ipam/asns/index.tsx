import type { Asn } from '@repo/api-client';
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
import { entityIcon } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { AsnChip, SummaryChip } from '~/components/summary-chips';
import { tsr } from '~/lib/api';
import { BGP_GROUP_TABS } from '~/lib/listing-tabs';

const AsnIcon = entityIcon('asn');

const columns: ServerColumnDef<Asn>[] = [
  {
    id: 'asn',
    header: 'ASN',
    sortField: 'asn',
    size: 200,
    cell: ({ row }) => <AsnChip summary={row.original} />,
  },
  {
    id: 'description',
    accessorKey: 'description',
    header: 'Description',
    cell: ({ row }) => row.original.description || <EmptyCell />,
  },
  {
    id: 'organization',
    header: 'Organization',
    size: 200,
    breakpoint: 'tablet',
    cell: ({ row }) => <SummaryChip kind="organization" summary={row.original.organization} />,
  },
  {
    id: 'sessionCount',
    header: 'Sessions',
    size: 110,
    cell: ({ row }) => <span className="tabular-nums">{row.original.sessionCount}</span>,
  },
];

export const Route = createFileRoute('/_app/ipam/asns/')({
  component: AsnsPage,
});

function AsnsPage() {
  useDocumentTitle('ASNs');
  const table = useServerTable<Asn>({ name: 'asns', columns });
  const { data, isPending, isLoading, isFetching } = tsr.listAsns.useQuery({
    queryKey: ['asns', table.query],
    queryData: { query: table.query },
    placeholderData: keepPreviousData,
  });
  const rows = data?.status === 200 ? data.body.data : [];
  const meta = data?.status === 200 ? data.body.meta : undefined;
  const isBlankSlate = !isLoading && !isFetching && meta?.totalItems === 0 && !table.search;

  const createButton = (
    <ButtonLink to="/ipam/asns/create">
      <Plus className="mr-2 h-4 w-4" />
      Create ASN
    </ButtonLink>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="ASNs"
        description="Autonomous system numbers your BGP sessions peer from and to."
        actions={createButton}
      >
        <ListingTabs tabs={BGP_GROUP_TABS} />
      </PageHeader>
      {isBlankSlate ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <AsnIcon className="text-text-muted mb-4 h-12 w-12" />
            <h3 className="mb-2 text-lg font-semibold">No ASNs yet</h3>
            <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
              Record your own and your peers' AS numbers before creating BGP sessions.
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
              searchPlaceholder="Search by AS number or description..."
              searchLabel="Search ASNs"
              searchableFields={['AS number', 'Description']}
              emptyMessage="No ASNs found"
              onRowClick={(row) => table.openPanel(row.id)}
            />
          </CardContent>
        </Card>
      )}
      <EntityPanel
        kind="asn"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(rows, delta)}
      />
    </div>
  );
}
