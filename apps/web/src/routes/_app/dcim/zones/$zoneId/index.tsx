import { createFileRoute, getRouteApi, Link } from '@tanstack/react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { Crown, MapPin, Network, Pencil, Truck, type LucideIcon } from 'lucide-react';

import type { ZoneController } from '@repo/api-client';

import { useUrlPanel } from '@repo/domain-ui/hooks/use-url-panel';
import { Badge } from '@repo/ui/components/badge';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { DataTable } from '@repo/ui/components/data-table';
import { FactGrid } from '@repo/ui/components/fact-grid';
import { EntityPanel } from '~/components/entity-panel';
import { tsr } from '~/lib/api';
import { ZoneInventoryCards } from './-inventory-cards';

import { usePermissions } from '~/hooks/use-permissions';

const zoneRoute = getRouteApi('/_app/dcim/zones/$zoneId');

export const Route = createFileRoute('/_app/dcim/zones/$zoneId/')({
  staticData: { breadcrumb: 'Overview' },
  component: ZoneOverview,
});

const zctrlColumns: ColumnDef<ZoneController>[] = [
  {
    accessorKey: 'name',
    header: 'Name',
    cell: ({ row }) => (
      <Link to="/dcim/zctrls/$zctrlId" params={{ zctrlId: row.original.id }} className="font-semibold hover:underline">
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
  const loaded = zoneRoute.useLoaderData();
  const { data } = tsr.getZoneById.useQuery({
    queryKey: ['zone', loaded.id],
    queryData: { params: { zoneId: loaded.id } },
  });
  const zone = data?.status === 200 ? data.body : loaded;
  const panel = useUrlPanel();
  const { data: inventory } = tsr.getZoneInventory.useQuery({
    queryKey: ['zone', zone.id, 'inventory'],
    queryData: { params: { zoneId: zone.id } },
  });

  return (
    <div className="space-y-4">
      {inventory?.status === 200 && <ZoneInventoryCards zone={zone} inventory={inventory.body} />}
      <FactGrid>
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
      </FactGrid>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Network className="h-5 w-5" />
            Zone Controllers
          </CardTitle>
          <CardDescription>Zone controller devices assigned to this zone.</CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            columns={zctrlColumns}
            data={zone.bridges}
            emptyMessage="No zone controllers assigned to this zone."
            onRowClick={(row) => panel.openPanel(row.id)}
          />
        </CardContent>
      </Card>
      <EntityPanel
        kind="bridge"
        id={panel.panelId}
        onClose={panel.closePanel}
        onStep={(delta) => panel.stepPanel(zone.bridges, delta)}
      />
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
  const { can } = usePermissions();
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="flex items-center gap-2 text-sm">
          <Icon className="h-4 w-4" />
          {title}
        </CardTitle>
        {can('zone', 'update') && (
          <Button variant="ghost" size="sm" className="h-7 px-2" asChild>
            <Link to={editTo} params={{ zoneId }} aria-label={`Edit ${title.toLowerCase()}`}>
              <Pencil className="mr-1 h-3 w-3" />
              Edit
            </Link>
          </Button>
        )}
      </CardHeader>
      <CardContent>
        <p className="text-muted-foreground text-sm">{address}</p>
      </CardContent>
    </Card>
  );
}
