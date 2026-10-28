import { Badge } from '@repo/ui/components/badge';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent } from '@repo/ui/components/card';
import { DataTable } from '@repo/ui/components/data-table';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import {
  EntityPanelCounts,
  EntityPanelFooter,
  EntityPanelHeader,
  EntityPanelSheet,
} from '@repo/ui/components/entity-panel';
import { FilterBuilder } from '@repo/ui/components/filter-builder';
import { LinkChip } from '@repo/ui/components/link-chip';
import { PageHeader } from '@repo/ui/components/page-header';
import { TableToolbar } from '@repo/ui/components/table-toolbar';
import { Tabs, TabsList, TabsTrigger } from '@repo/ui/components/tabs';
import type { ActiveFilter, FilterFieldConfig, FilterOperator } from '@repo/ui/hooks/use-filters';
import type { ColumnDef } from '@tanstack/react-table';
import { Boxes, Clock, Info, Plus, Shield, Tag, User } from 'lucide-react';
import { useMemo, useState } from 'react';

import { people, personStatusVariant, type Person } from '../../lib/fixtures';

const columns: ColumnDef<Person>[] = [
  {
    accessorKey: 'name',
    header: 'Name',
    cell: ({ row }) => <span className="font-medium underline">{row.original.name}</span>,
  },
  { accessorKey: 'email', header: 'Email' },
  {
    accessorKey: 'role',
    header: 'Role',
    size: 140,
    cell: ({ row }) => <LinkChip to="/" icon={Shield} label={row.original.role} />,
  },
  {
    accessorKey: 'status',
    header: 'Status',
    size: 120,
    cell: ({ row }) => <Badge variant={personStatusVariant[row.original.status]}>{row.original.status}</Badge>,
  },
  {
    accessorKey: 'createdAt',
    header: 'Created',
    size: 130,
    cell: ({ row }) => <span className="text-text-muted">{row.original.createdAt}</span>,
  },
];

const filterFields: FilterFieldConfig[] = [
  { field: 'name', label: 'Name', type: 'string' },
  { field: 'role', label: 'Role', type: 'enum', options: ['Admin', 'Member', 'Viewer'] },
  { field: 'status', label: 'Status', type: 'enum', options: ['active', 'invited', 'disabled'] },
];

function matchesFilter(person: Person, { field, operator, value }: ActiveFilter) {
  const actual = field === 'name' || field === 'role' || field === 'status' ? person[field] : '';
  if (operator === 'eq') return actual === value;
  if (operator === 'neq') return actual !== value;
  if (operator === 'contains') return actual.toLowerCase().includes(value.toLowerCase());
  return true;
}

function ListingHeader() {
  return (
    <PageHeader
      title="Title 1"
      description="Sub: one sentence on what the default view lists. Title on the bare page, no card, no icon."
      actions={
        <>
          <Button variant="outline" size="sm">
            Secondary action
          </Button>
          <Button size="sm">
            <Plus className="mr-2 h-4 w-4" />
            Create item
          </Button>
        </>
      }
    >
      <Tabs defaultValue="all">
        <TabsList>
          <TabsTrigger value="all">All items</TabsTrigger>
          <TabsTrigger value="archived">Archived</TabsTrigger>
        </TabsList>
      </Tabs>
    </PageHeader>
  );
}

/** Sample listing page; copy this file for a new list route, it is not a library export. Recipe: Guides → Building Pages. */
export function ListingPage() {
  const [selected, setSelected] = useState<Person | null>(null);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<ActiveFilter[]>([]);

  const rows = useMemo(() => {
    const term = search.toLowerCase();
    return people.filter(
      (person) =>
        (person.name.toLowerCase().includes(term) || person.email.toLowerCase().includes(term)) &&
        filters.every((filter) => matchesFilter(person, filter)),
    );
  }, [search, filters]);

  const addFilter = (field: string, operator: FilterOperator, value: string) =>
    setFilters((prev) => [...prev, { id: `${field}-${operator}-${value}`, field, operator, value }]);

  return (
    <div className="space-y-6 p-6">
      <ListingHeader />
      <Card>
        <CardContent className="space-y-4">
          <TableToolbar
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search by name or email..."
            searchLabel="Search items"
            searchableFields={['Name', 'Email']}
          >
            <FilterBuilder
              fields={filterFields}
              activeFilters={filters}
              onAdd={addFilter}
              onRemove={(id) => setFilters((prev) => prev.filter((filter) => filter.id !== id))}
              onClear={() => setFilters([])}
            />
          </TableToolbar>
          <DataTable
            name="sb-sample-listing"
            columns={columns}
            data={rows}
            enablePagination
            emptyMessage="No items match the search and filters."
            onRowClick={setSelected}
          />
        </CardContent>
      </Card>
      <DetailSheet item={selected} onClose={() => setSelected(null)} />
    </div>
  );
}

export function EmptyListingPage() {
  return (
    <div className="space-y-6 p-6">
      <ListingHeader />
      <Card>
        <CardContent className="flex flex-col items-center justify-center py-12">
          <Boxes className="text-text-muted mb-4 h-12 w-12" />
          <h3 className="mb-2 text-lg font-semibold">No items yet</h3>
          <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
            Blank slate keeps the header. One sentence on why the list is empty and what the button does.
          </p>
          <Button>Create item</Button>
        </CardContent>
      </Card>
    </div>
  );
}

/** Right-hand row panel: header with status, related counts, sections of rows, then actions. */
function DetailSheet({ item, onClose }: { item: Person | null; onClose: () => void }) {
  return (
    <EntityPanelSheet
      open={item !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {item && (
        <>
          <EntityPanelHeader
            icon={User}
            title={item.name}
            status={<Badge variant={personStatusVariant[item.status]}>{item.status}</Badge>}
          />

          <div className="mt-6 space-y-5">
            <EntityPanelCounts
              counts={[
                { label: 'Teams', value: 3 },
                { label: 'API keys', value: 2 },
              ]}
            />

            <DetailSection icon={Info} title="Card of this and that (every section has an icon)">
              <SummaryRow label="Email">{item.email}</SummaryRow>
              <SummaryRow label="Role">
                <LinkChip to="/" icon={Shield} label={item.role} />
              </SummaryRow>
            </DetailSection>

            <DetailSection icon={Tag} title="Another section">
              <SummaryRow label="Rule">Every main listing opens a side panel on row click</SummaryRow>
              <SummaryRow label="Empty value">{null}</SummaryRow>
            </DetailSection>

            <DetailSection icon={Clock} title="Timestamps">
              <SummaryRow label="Created">{item.createdAt}</SummaryRow>
              <SummaryRow label="Updated">{item.updatedAt}</SummaryRow>
            </DetailSection>
          </div>

          <EntityPanelFooter
            onClose={onClose}
            actions={<Button variant="outline">Secondary action</Button>}
            fullPage={{ to: '/' }}
          />
        </>
      )}
    </EntityPanelSheet>
  );
}
