import { TagFilter, type TagFilterOption } from '@repo/ui/components/tag-filter';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

const options: TagFilterOption[] = [
  { id: 'ew', name: 'East West', color: '2196f3', count: 11244 },
  { id: 'ns', name: 'North South', color: '3f51b5', count: 4066 },
  { id: 'oob', name: 'OOB', color: '9e9e9e', count: 207 },
  { id: 'red', name: 'Cabling Red', color: 'f44336', count: 38785 },
  { id: 'yellow', name: 'Cabling Yellow', color: 'ffeb3b', count: 7 },
  { id: 'green', name: 'Cabling Green', color: '4caf50', count: 20 },
];

function Controlled() {
  const [selected, setSelected] = useState<string[]>(['red']);
  return (
    <div className="space-y-3">
      <TagFilter options={options} selected={selected} onChange={setSelected} />
      <p className="text-text-muted font-mono text-xs">selected: {selected.join(', ') || 'none'}</p>
    </div>
  );
}

const meta = {
  title: 'Domain/TagFilter',
  component: TagFilter,
  args: { options, selected: [], onChange: fn() },
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component:
          'Toolbar multi-select for tag filters, with per-tag counts. Sits in the `ServerDataTable` toolbar next to the filter builder. Selecting several tags narrows to rows carrying every one of them.',
      },
    },
  },
} satisfies Meta<typeof TagFilter>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithSelection: Story = {
  args: { selected: ['red', 'ew'] },
};

export const WithoutCounts: Story = {
  args: { options: options.map(({ count: _count, ...rest }) => rest) },
};

export const Interactive: Story = {
  render: () => <Controlled />,
};
