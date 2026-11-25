import type { CloudInitTemplate } from '@repo/api-client';
import { Button } from '@repo/ui/components/button';
import { DataTable } from '@repo/ui/components/data-table';
import { formatShortDateTime } from '@repo/utils';
import type { ColumnDef } from '@tanstack/react-table';
import { Pencil, Trash2 } from 'lucide-react';
import { useState, type ComponentProps } from 'react';
import { CloudInitTemplateDialog, DeleteCloudInitTemplateDialog } from './cloud-init-template-dialog';
import { ServerPagination } from './server-pagination';

type PaginationProps = Omit<ComponentProps<typeof ServerPagination>, 'meta'>;

interface CloudInitTemplatesTableProps extends PaginationProps {
  templates: CloudInitTemplate[];
  meta: ComponentProps<typeof ServerPagination>['meta'] | undefined;
  emptyMessage: string;
  saving: boolean;
  deleting: boolean;
  onUpdate: (id: string, body: { name: string; content: string }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

/** The saved cloud-init templates with edit and delete; each app supplies the data and the writes. */
export function CloudInitTemplatesTable({
  templates,
  meta,
  emptyMessage,
  saving,
  deleting,
  onUpdate,
  onDelete,
  ...pagination
}: CloudInitTemplatesTableProps) {
  const [editing, setEditing] = useState<CloudInitTemplate | null>(null);
  const [deletingTemplate, setDeletingTemplate] = useState<CloudInitTemplate | null>(null);

  const columns: ColumnDef<CloudInitTemplate>[] = [
    {
      accessorKey: 'name',
      header: 'Name',
      cell: ({ row }) => <span className="font-medium">{row.original.name ?? 'Untitled'}</span>,
    },
    {
      accessorKey: 'updatedAt',
      header: 'Updated',
      cell: ({ row }) => <span className="text-sm">{formatShortDateTime(row.original.updatedAt)}</span>,
    },
    {
      id: 'actions',
      header: '',
      cell: ({ row }) => (
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="outline" onClick={() => setEditing(row.original)}>
            <Pencil className="h-4 w-4" />
            <span className="sr-only">Edit</span>
          </Button>
          <Button size="sm" variant="destructive" onClick={() => setDeletingTemplate(row.original)}>
            <Trash2 className="h-4 w-4" />
            <span className="sr-only">Delete</span>
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      {meta && <ServerPagination meta={meta} {...pagination} />}
      <DataTable columns={columns} data={templates} emptyMessage={emptyMessage} />
      {editing && (
        <CloudInitTemplateDialog
          template={editing}
          saving={saving}
          onSave={(body) => onUpdate(editing.id, body)}
          onClose={() => setEditing(null)}
        />
      )}
      <DeleteCloudInitTemplateDialog
        template={deletingTemplate}
        deleting={deleting}
        onDelete={async () => {
          if (deletingTemplate) await onDelete(deletingTemplate.id);
        }}
        onClose={() => setDeletingTemplate(null)}
      />
    </div>
  );
}
