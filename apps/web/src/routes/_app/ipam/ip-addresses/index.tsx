import type { IpAddress } from '@repo/api-client';

import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { Badge } from '@repo/ui/components/badge';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';

import { getIpamStatusBadgeVariant } from '@repo/utils';
import { keepPreviousData } from '@tanstack/react-query';
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router';
import { tsr } from '~/lib/api';

const columns: ServerColumnDef<IpAddress>[] = [
  {
    id: 'address',
    accessorKey: 'address',
    header: 'Address',
    sortField: 'address',
    size: 200,
    cell: ({ row }) => <span className="font-mono text-sm">{row.original.address}</span>,
  },
  {
    id: 'status',
    accessorKey: 'status',
    header: 'Status',
    size: 120,
    cell: ({ row }) => <Badge variant={getIpamStatusBadgeVariant(row.original.status)}>{row.original.status}</Badge>,
  },
  {
    id: 'dnsName',
    accessorKey: 'dnsName',
    header: 'DNS Name',
    cell: ({ row }) => (
      <span className="text-sm">{row.original.dnsName || <span className="text-muted-foreground">--</span>}</span>
    ),
  },
  {
    id: 'createdAt',
    header: 'Created',
    sortField: 'createdAt',
    breakpoint: 'desktop',
    size: 110,
    cell: ({ row }) => (
      <span className="text-muted-foreground text-sm">{new Date(row.original.createdAt).toLocaleDateString()}</span>
    ),
  },
];

export const Route = createFileRoute('/_app/ipam/ip-addresses/')({
  component: IpAddressesPage,
});

function IpAddressesPage() {
  useDocumentTitle('IP Addresses');
  const navigate = useNavigate();
  const table = useServerTable<IpAddress>({ name: 'ip-addresses', columns });

  const ipAddressesQuery = tsr.listIpAddresses.useQuery({
    queryKey: ['ip-addresses', table.query],
    queryData: { query: table.query },
    placeholderData: keepPreviousData,
  });

  const rows = ipAddressesQuery.data?.status === 200 ? ipAddressesQuery.data.body.data : [];
  const meta = ipAddressesQuery.data?.status === 200 ? ipAddressesQuery.data.body.meta : undefined;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>IP Addresses</CardTitle>
              <CardDescription>Manage IP addresses.</CardDescription>
            </div>
            <Button asChild>
              <Link to="/ipam/ip-addresses/create">Create IP Address</Link>
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <ServerDataTable
            table={table}
            data={rows}
            meta={meta}
            isPending={ipAddressesQuery.isPending}
            isFetching={ipAddressesQuery.isFetching && !ipAddressesQuery.isLoading}
            searchPlaceholder="Search IP addresses..."
            searchLabel="Search IP addresses"
            searchableFields={['Address', 'DNS name']}
            emptyMessage="No IP addresses found"
            onRowClick={(row) => {
              void navigate({
                to: '/ipam/ip-addresses/$ipAddressId',
                params: { ipAddressId: row.id },
              });
            }}
          />
        </CardContent>
      </Card>
    </div>
  );
}
