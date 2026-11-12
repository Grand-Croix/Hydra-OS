import { keepPreviousData } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { MoreHorizontal, Plus, Users } from 'lucide-react';

import type { ZoneContact } from '@repo/api-client';

import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { Badge } from '@repo/ui/components/badge';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu';
import { formatPhoneNumber } from '@repo/utils';
import { usePermissions } from '~/hooks/use-permissions';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/dcim/zones/$zoneId/contacts/')({
  staticData: { breadcrumb: 'Contacts' },
  component: ZoneContactsPage,
});

const contactColumns: ServerColumnDef<ZoneContact>[] = [
  {
    accessorKey: 'name',
    header: 'Name',
    sortField: 'name',
    cell: ({ row }) => (
      <div className="flex items-center gap-2">
        <span className="font-semibold">{row.original.name || '-'}</span>
        {row.original.isShippingContact && (
          <Badge variant="secondary" className="text-xs">
            Shipping
          </Badge>
        )}
      </div>
    ),
  },
  {
    accessorKey: 'email',
    header: 'Email',
    sortField: 'email',
    cell: ({ row }) => row.original.email || '-',
  },
  {
    accessorKey: 'phone',
    header: 'Phone',
    sortField: 'phone',
    cell: ({ row }) => formatPhoneNumber(row.original.phone) || '-',
    breakpoint: 'tablet',
  },
  {
    accessorKey: 'contactType',
    header: 'Contact Type',
    sortField: 'contactType',
    cell: ({ row }) => row.original.contactType || '-',
    breakpoint: 'tablet',
  },
  {
    id: 'actions',
    header: '',
    size: 50,
    cell: ({ row }) => <ContactActions contact={row.original} />,
  },
];

function ContactActions({ contact }: { contact: ZoneContact }) {
  const params = Route.useParams();
  const { can } = usePermissions();
  if (!can('zone', 'update')) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="h-8 w-8 p-0" aria-label={`Actions for ${contact.name}`}>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <Link
            to="/dcim/zones/$zoneId/contacts/$contactId/edit"
            params={{
              zoneId: params.zoneId,
              contactId: contact.id,
            }}
            className="w-full"
          >
            Edit Contact
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link
            to="/dcim/zones/$zoneId/contacts/$contactId/delete"
            params={{
              zoneId: params.zoneId,
              contactId: contact.id,
            }}
            className="text-destructive w-full"
          >
            Delete Contact
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ZoneContactsPage() {
  const { zoneId } = Route.useParams();
  const { can } = usePermissions();
  const table = useServerTable<ZoneContact>({ name: 'zone-contacts', columns: contactColumns });

  const { data, isPending, isFetching } = tsr.getZoneContacts.useQuery({
    queryKey: ['zone', zoneId, 'contacts', table.query],
    queryData: { params: { zoneId }, query: table.query },
    placeholderData: keepPreviousData,
  });

  const items = data?.status === 200 ? data.body.data : [];
  const meta = data?.status === 200 ? data.body.meta : undefined;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-6">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2">
            <Users className="h-5 w-5" />
            Contacts
          </CardTitle>
          <CardDescription>Manage contact information for this zone.</CardDescription>
        </div>
        {can('zone', 'update') && (
          <Button className="flex items-center gap-2" asChild>
            <Link to="/dcim/zones/$zoneId/contacts/create" params={{ zoneId }}>
              <Plus className="h-4 w-4" />
              Create Contact
            </Link>
          </Button>
        )}
      </CardHeader>
      <CardContent>
        <ServerDataTable
          table={table}
          data={items}
          meta={meta}
          isPending={isPending}
          isFetching={isFetching && !isPending}
          searchPlaceholder="Search contacts..."
          searchLabel="Search contacts"
          emptyMessage="No contacts found."
        />
      </CardContent>
    </Card>
  );
}
