import { FilterBuilder } from '@repo/ui/components/filter-builder';
import type { ActiveFilter, FilterFieldConfig, FilterOperator } from '@repo/ui/hooks/use-filters';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

// One field per FilterFieldType: string, number, enum (options), date.
const fields: FilterFieldConfig[] = [
  { field: 'hostname', label: 'Hostname', type: 'string' },
  { field: 'gpuCount', label: 'GPU count', type: 'number' },
  {
    field: 'status',
    label: 'Status',
    type: 'enum',
    options: ['online', 'offline', 'provisioning', 'decommissioned'],
  },
  { field: 'createdAt', label: 'Created', type: 'date' },
];

// Every table filter is a pill, a foreign key or a flag too: never a dropdown beside the table.
const portFields: FilterFieldConfig[] = [
  { field: 'zone', label: 'Zone', type: 'enum', options: ['PHX-1', 'ASH-2', 'AMS-1'] },
  { field: 'device', label: 'Device', type: 'string' },
  { field: 'type', label: 'Type', type: 'enum', options: ['rj-45', 'de-9', 'usb-c'] },
  { field: 'cabled', label: 'Cabled', type: 'enum', options: ['Yes', 'No'] },
];

function ControlledFilterBuilder({
  initialFilters = [],
  filterFields = fields,
}: {
  initialFilters?: ActiveFilter[];
  filterFields?: FilterFieldConfig[];
}) {
  const [filters, setFilters] = useState<ActiveFilter[]>(initialFilters);

  const addFilter = (field: string, operator: FilterOperator, value: string) =>
    setFilters((prev) => [...prev, { id: `${field}-${operator}-${value}`, field, operator, value }]);

  return (
    <div className="w-[640px] space-y-4">
      <FilterBuilder
        fields={filterFields}
        activeFilters={filters}
        onAdd={addFilter}
        onRemove={(id) => setFilters((prev) => prev.filter((filter) => filter.id !== id))}
        onClear={() => setFilters([])}
      />
      <pre className="text-text-muted font-mono text-xs">{JSON.stringify(filters, null, 2)}</pre>
    </div>
  );
}

const meta = {
  title: 'Data Display/FilterBuilder',
  component: FilterBuilder,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof FilterBuilder>;

export default meta;
type Story = StoryObj<typeof ControlledFilterBuilder>;

export const Default: Story = {
  render: () => <ControlledFilterBuilder />,
};

export const WithActiveFilters: Story = {
  render: () => (
    <ControlledFilterBuilder
      initialFilters={[
        {
          id: 'status-eq-online',
          field: 'status',
          operator: 'eq',
          value: 'online',
        },
        {
          id: 'gpuCount-gte-8',
          field: 'gpuCount',
          operator: 'gte',
          value: '8',
        },
      ]}
    />
  ),
};

export const ForeignKeysAndFlags: Story = {
  parameters: {
    docs: {
      description: {
        story:
          'A small catalog (zone, rack, organization) is an `enum` of names, a large one (device, model) a `string` matched by name, a flag an `enum` of `Yes` / `No`. Tables never add a zone dropdown or a cabled toggle next to the pills.',
      },
    },
  },
  render: () => (
    <ControlledFilterBuilder
      filterFields={portFields}
      initialFilters={[
        { id: 'zone-eq-PHX-1', field: 'zone', operator: 'eq', value: 'PHX-1' },
        { id: 'device-contains-softgate', field: 'device', operator: 'contains', value: 'softgate' },
        { id: 'cabled-eq-Yes', field: 'cabled', operator: 'eq', value: 'Yes' },
      ]}
    />
  ),
};
