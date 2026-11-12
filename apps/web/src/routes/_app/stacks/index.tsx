import type { StackSummary } from '@repo/api-client';
import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@repo/ui/components/card';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { keepPreviousData } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { tsr } from '~/lib/api';

import { StackPhaseBadge } from './-phase-badge';

const columns: ServerColumnDef<StackSummary>[] = [
  {
    id: 'name',
    accessorKey: 'name',
    header: 'Name',
    sortField: 'name',
    size: 240,
    cell: ({ row }) => <span className="text-sm font-medium">{row.original.name}</span>,
  },
  {
    id: 'phase',
    header: 'Phase',
    sortField: 'phase',
    size: 130,
    cell: ({ row }) => <StackPhaseBadge phase={row.original.phase} />,
  },
  {
    id: 'hosts',
    header: 'Hosts',
    size: 110,
    cell: ({ row }) => <span className="text-muted-foreground text-sm">{row.original.hostCount}</span>,
  },
  {
    id: 'roles',
    header: 'Roles',
    size: 90,
    breakpoint: 'desktop',
    cell: ({ row }) => <span className="text-muted-foreground text-sm">{row.original.roleCount}</span>,
  },
  {
    id: 'updatedAt',
    header: 'Updated',
    sortField: 'updatedAt',
    size: 120,
    breakpoint: 'desktop',
    cell: ({ row }) => (
      <span className="text-muted-foreground text-sm">
        {row.original.updatedAt ? new Date(row.original.updatedAt).toLocaleDateString() : '—'}
      </span>
    ),
  },
];

export const Route = createFileRoute('/_app/stacks/')({
  staticData: { breadcrumb: 'Stacks' },
  component: StacksPage,
});

function StacksPage() {
  useDocumentTitle('Stacks');
  const navigate = useNavigate();
  const table = useServerTable<StackSummary>({ name: 'stacks', columns });

  const query = tsr.getStacks.useQuery({
    queryKey: ['stacks', table.query],
    queryData: { query: table.query },
    placeholderData: keepPreviousData,
  });

  const rows = query.data?.status === 200 ? query.data.body.data : [];
  const meta = query.data?.status === 200 ? query.data.body.meta : undefined;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>Stacks</CardTitle>
            <Button asChild>
              <Link to="/stacks/create">New Stack</Link>
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <ServerDataTable
            table={table}
            data={rows}
            meta={meta}
            isPending={query.isPending}
            isFetching={query.isFetching && !query.isLoading}
            searchPlaceholder="Search stacks..."
            emptyMessage="No stacks yet. Create one to start reconciling infrastructure."
            onRowClick={(row) => {
              void navigate({ to: '/stacks/$stackId', params: { stackId: row.id } });
            }}
          />
        </CardContent>
      </Card>
    </div>
  );
}
