import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { DataTable } from '@repo/ui/components/data-table';
import type { ColumnDef } from '@tanstack/react-table';
import type { LucideIcon } from 'lucide-react';
import type { usePagination } from '../hooks/use-pagination';
import { ServerPagination } from './server-pagination';

interface RelatedCardProps<T> {
  icon: LucideIcon;
  title: string;
  description: string;
  emptyMessage: string;
  columns: ColumnDef<T>[];
  rows: T[];
  meta: { page: number; pageSize: number; totalItems: number; totalPages: number } | undefined;
  isPending: boolean;
  pagination: ReturnType<typeof usePagination>;
  onRowClick?: (row: T) => void;
}

/** Detail-page card listing a record's related rows from a list endpoint, paginated server-side. */
export function RelatedCard<T>({
  icon: Icon,
  title,
  description,
  emptyMessage,
  columns,
  rows,
  meta,
  isPending,
  pagination,
  onRowClick,
}: RelatedCardProps<T>) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Icon className="h-5 w-5" />
          {title}
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <DataTable
          columns={columns}
          data={rows}
          emptyMessage={isPending ? 'Loading…' : emptyMessage}
          onRowClick={onRowClick}
        />
        {meta && meta.totalPages > 1 && (
          <ServerPagination
            meta={meta}
            onPageChange={pagination.setPage}
            pageSize={pagination.pageSize}
            onPageSizeChange={pagination.setPageSize}
          />
        )}
      </CardContent>
    </Card>
  );
}

interface ReferenceCardProps<T> {
  icon: LucideIcon;
  title: string;
  description: string;
  emptyMessage: string;
  columns: ColumnDef<T>[];
  rows: T[];
}

/** Detail-page card listing related rows that arrived with the record itself, so it needs no paging. */
export function ReferenceCard<T>({
  icon: Icon,
  title,
  description,
  emptyMessage,
  columns,
  rows,
}: ReferenceCardProps<T>) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Icon className="h-5 w-5" />
          {title}
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <DataTable columns={columns} data={rows} emptyMessage={emptyMessage} />
      </CardContent>
    </Card>
  );
}
