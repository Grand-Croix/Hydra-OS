import { ColumnPicker } from '@repo/ui/components/column-picker';
import { FilterBuilder } from '@repo/ui/components/filter-builder';
import { TableToolbar } from '@repo/ui/components/table-toolbar';
import type { ActiveFilter, FilterFieldConfig, FilterOperator } from '@repo/ui/hooks/use-filters';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

const fields: FilterFieldConfig[] = [
  { field: 'gpuCount', label: 'GPU Count', type: 'number' },
  { field: 'gpuModel', label: 'GPU Model', type: 'string' },
  { field: 'memoryGb', label: 'Memory (GB)', type: 'number' },
  { field: 'status', label: 'Status', type: 'enum', options: ['Inventory', 'Provisioned', 'Deprovisioning'] },
  { field: 'isHealthy', label: 'Health', type: 'enum', options: ['Healthy', 'Unhealthy'] },
];

const columns = [
  { id: 'name', label: 'Name' },
  { id: 'ip', label: 'IP' },
  { id: 'gpu', label: 'GPU / CPU' },
  { id: 'status', label: 'Status' },
];
const defaultVisibleIds = columns.map((column) => column.id);

const serverFilters: ActiveFilter[] = [
  { id: 'gpuCount-eq-2', field: 'gpuCount', operator: 'eq', value: '2' },
  { id: 'gpuModel-neq-NVIDIA B200', field: 'gpuModel', operator: 'neq', value: 'NVIDIA B200' },
  { id: 'isHealthy-eq-Healthy', field: 'isHealthy', operator: 'eq', value: 'Healthy' },
];

function ControlledToolbar({
  initialFilters = [],
  withFilters = true,
  withActions = false,
}: {
  initialFilters?: ActiveFilter[];
  withFilters?: boolean;
  withActions?: boolean;
}) {
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<ActiveFilter[]>(initialFilters);
  const [visibleIds, setVisibleIds] = useState(defaultVisibleIds);

  const addFilter = (field: string, operator: FilterOperator, value: string) =>
    setFilters((prev) => [...prev, { id: `${field}-${operator}-${value}`, field, operator, value }]);

  return (
    <TableToolbar
      search={search}
      onSearchChange={setSearch}
      searchPlaceholder="Search by name, ID, IP, GPU, or zone..."
      searchLabel="Search servers"
      searchableFields={['Name', 'ID', 'IP', 'GPU', 'Zone']}
    >
      {withFilters && (
        <FilterBuilder
          fields={fields}
          activeFilters={filters}
          onAdd={addFilter}
          onRemove={(id) => setFilters((prev) => prev.filter((filter) => filter.id !== id))}
          onClear={() => setFilters([])}
        />
      )}
      {withActions && (
        <ColumnPicker
          className="ml-auto"
          columns={columns}
          visibleIds={visibleIds}
          onToggle={(id, visible) =>
            setVisibleIds((prev) => (visible ? [...prev, id] : prev.filter((visibleId) => visibleId !== id)))
          }
          onReset={() => setVisibleIds(defaultVisibleIds)}
          isDefault={visibleIds.length === defaultVisibleIds.length}
        />
      )}
    </TableToolbar>
  );
}

const meta = {
  title: 'Data Display/TableToolbar',
  component: TableToolbar,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof TableToolbar>;

export default meta;
type Story = StoryObj<typeof ControlledToolbar>;

export const Default: Story = {
  render: () => <ControlledToolbar />,
};

export const WithActiveFilters: Story = {
  render: () => <ControlledToolbar initialFilters={serverFilters} />,
};

export const WithPageActions: Story = {
  render: () => <ControlledToolbar initialFilters={serverFilters} withActions />,
};

export const SearchOnly: Story = {
  render: () => <ControlledToolbar withFilters={false} />,
};
