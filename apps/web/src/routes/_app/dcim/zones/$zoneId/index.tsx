import { createFileRoute, getRouteApi, Link, useNavigate } from '@tanstack/react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { Crown, MapPin, Network, Pencil, Truck, type LucideIcon } from 'lucide-react';

import type { ZoneBridge } from '@repo/api-client';

import { Badge } from '@repo/ui/components/badge';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { DataTable } from '@repo/ui/components/data-table';

const zoneRoute = getRouteApi('/_app/dcim/zones/$zoneId');

export const Route = createFileRoute('/_app/dcim/zones/$zoneId/')({
  staticData: { breadcrumb: 'Overview' },
  component: ZoneOverview,
});

const bridgeColumns: ColumnDef<ZoneBridge>[] = [
  {
    accessorKey: 'name',
    header: 'Name',
    cell: ({ row }) => (
      <Link
        to="/dcim/bridges/$bridgeId"
        params={{ bridgeId: row.original.id }}
        className="font-semibold hover:underline"
      >
        {row.original.name}
      </Link>
    ),
  },
  {
    id: 'online',
    header: 'Online',
    cell: ({ row }) => (
      <div className="flex items-center gap-1.5">
        <Badge variant={row.original.online ? 'success' : 'destructive'}>
          {row.original.online ? 'Online' : 'Offline'}
        </Badge>
        {row.original.is_leader ? (
          <Badge variant="info" className="gap-1">
            <Crown className="h-3 w-3" />
            Leader
          </Badge>
        ) : null}
      </div>
    ),
  },
  {
    accessorKey: 'id',
    header: 'ID',
    cell: ({ row }) => <span className="text-muted-foreground">{row.original.id}</span>,
  },
];

function ZoneOverview() {
  const zone = zoneRoute.useLoaderData();
  const navigate = useNavigate();

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <AddressCard
          icon={MapPin}
          title="Primary Address"
          address={zone.primaryAddress?.formattedAddress || 'No address on file'}
          editTo="/dcim/zones/$zoneId/primary-address-edit"
        />
        <AddressCard
          icon={Truck}
          title="Shipping Address"
          address={zone.shippingAddress?.formattedAddress || 'Same as primary address'}
          editTo="/dcim/zones/$zoneId/shipping-address-edit"
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Network className="h-5 w-5" />
            Bridges
          </CardTitle>
          <CardDescription>Bridge devices assigned to this zone.</CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            columns={bridgeColumns}
            data={zone.bridges}
            emptyMessage="No bridges assigned to this zone."
            onRowClick={(row) => navigate({ to: '/dcim/bridges/$bridgeId', params: { bridgeId: row.id } })}
          />
        </CardContent>
      </Card>
    </div>
  );
}

function AddressCard({
  icon: Icon,
  title,
  address,
  editTo,
}: {
  icon: LucideIcon;
  title: string;
  address: string;
  editTo: '/dcim/zones/$zoneId/primary-address-edit' | '/dcim/zones/$zoneId/shipping-address-edit';
}) {
  const { zoneId } = zoneRoute.useParams();
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="flex items-center gap-2 text-sm">
          <Icon className="h-4 w-4" />
          {title}
        </CardTitle>
        <Button variant="ghost" size="sm" className="h-7 px-2" asChild>
          <Link to={editTo} params={{ zoneId }}>
            <Pencil className="mr-1 h-3 w-3" />
            Edit
          </Link>
        </Button>
      </CardHeader>
      <CardContent>
        <p className="text-muted-foreground text-sm">{address}</p>
      </CardContent>
    </Card>
  );
}
