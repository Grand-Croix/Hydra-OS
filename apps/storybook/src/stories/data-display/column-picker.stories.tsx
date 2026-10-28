import { ColumnPicker, type ColumnPickerOption } from '@repo/ui/components/column-picker';
import { DataTable } from '@repo/ui/components/data-table';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ColumnDef } from '@tanstack/react-table';
import { useState } from 'react';
import { expect, fn, within } from 'storybook/test';

import { people, type Person } from '../../lib/fixtures';

const columns: ColumnDef<Person>[] = [
  { accessorKey: 'name', header: 'Name' },
  { accessorKey: 'email', header: 'Email', size: 220 },
  { accessorKey: 'role', header: 'Role' },
  { accessorKey: 'status', header: 'Status' },
];

const options: ColumnPickerOption[] = [
  { id: 'name', label: 'Name' },
  { id: 'email', label: 'Email' },
  { id: 'role', label: 'Role' },
  { id: 'status', label: 'Status' },
];

const defaultVisible = ['name', 'email'];

function PickerWithTable() {
  const [visibleIds, setVisibleIds] = useState(defaultVisible);
  const isDefault =
    visibleIds.length === defaultVisible.length && defaultVisible.every((id) => visibleIds.includes(id));
  const columnVisibility = Object.fromEntries(options.map((option) => [option.id, visibleIds.includes(option.id)]));

  return (
    <div className="space-y-4">
      <ColumnPicker
        columns={options}
        visibleIds={visibleIds}
        onToggle={(id, visible) => setVisibleIds((prev) => (visible ? [...prev, id] : prev.filter((v) => v !== id)))}
        onReset={() => setVisibleIds(defaultVisible)}
        isDefault={isDefault}
      />
      <DataTable name="sb-column-picker" columns={columns} data={people} columnVisibility={columnVisibility} />
    </div>
  );
}

const meta = {
  title: 'Data Display/ColumnPicker',
  component: ColumnPicker,
  parameters: { layout: 'padded' },
  args: { columns: options, visibleIds: defaultVisible, onToggle: fn(), onReset: fn(), isDefault: true },
  render: () => <PickerWithTable />,
} satisfies Meta<typeof ColumnPicker>;

export default meta;
type Story = StoryObj<typeof meta>;

export const HiddenByDefault: Story = {
  play: async ({ canvas, userEvent }) => {
    const menu = within(document.body);
    await expect(canvas.queryByRole('columnheader', { name: /role/i })).not.toBeInTheDocument();

    canvas.getByRole('button', { name: 'Choose columns' }).focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.click(await menu.findByRole('menuitemcheckbox', { name: 'Role' }));
    await expect(canvas.getByRole('columnheader', { name: /role/i })).toBeVisible();

    await userEvent.click(menu.getByRole('menuitem', { name: 'Reset to default' }));
    await expect(canvas.queryByRole('columnheader', { name: /role/i })).not.toBeInTheDocument();
  },
};
