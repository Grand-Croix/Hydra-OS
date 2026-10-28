import type { SupportContact } from '@repo/api-client';
import { Badge } from '@repo/ui/components/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { DataTable } from '@repo/ui/components/data-table';
import type { ColumnDef } from '@tanstack/react-table';
import { Contact } from 'lucide-react';
import { EmptyCell } from '~/components/empty-cell';

const columns: ColumnDef<SupportContact>[] = [
  { id: 'name', accessorKey: 'name', header: 'Name', size: 200 },
  {
    id: 'title',
    accessorKey: 'title',
    header: 'Title',
    size: 180,
    cell: ({ row }) => row.original.title || <EmptyCell />,
  },
  {
    id: 'email',
    accessorKey: 'email',
    header: 'Email',
    size: 240,
    cell: ({ row }) => (
      <a href={`mailto:${row.original.email}`} className="hover:text-primary underline">
        {row.original.email}
      </a>
    ),
  },
  {
    id: 'phone',
    accessorKey: 'phone',
    header: 'Phone',
    size: 160,
    cell: ({ row }) => row.original.phone || <EmptyCell />,
  },
  {
    id: 'roles',
    header: 'Roles',
    cell: ({ row }) =>
      row.original.roles.length === 0 ? (
        <EmptyCell />
      ) : (
        <div className="flex flex-wrap gap-1">
          {row.original.roles.map((role) => (
            <Badge key={role} variant="outline">
              {role}
            </Badge>
          ))}
        </div>
      ),
  },
];

export function SupportContactsCard({ contacts, description }: { contacts: SupportContact[]; description: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Contact className="h-5 w-5" />
          Contacts
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <DataTable columns={columns} data={contacts} emptyMessage="No contacts recorded" />
      </CardContent>
    </Card>
  );
}
