import { StagedTagList, type StagedTag } from '@repo/ui/components/staged-tag-list';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';

const available: StagedTag[] = [
  { id: 'ew', name: 'East West', color: '2196f3' },
  { id: 'ns', name: 'North South', color: '3f51b5' },
  { id: 'oob', name: 'OOB', color: '9e9e9e' },
  { id: 'red', name: 'Cabling Red', color: 'f44336' },
  { id: 'green', name: 'Cabling Green', color: '4caf50' },
];
const assigned = available.filter((tag) => ['ew', 'red'].includes(tag.id));

const meta = {
  title: 'Domain/StagedTagList',
  component: StagedTagList,
  args: { assigned, available, onSave: fn(async () => undefined) },
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component:
          'Staged tag editor mounted in device and interface headers. Clicking a chip stages its removal (dashed, faded, undo icon); "+ Add tag" stages an addition; Save and Cancel appear only while something is staged. The app passes the `replaceObjectTags` mutation as `onSave`.',
      },
    },
  },
} satisfies Meta<typeof StagedTagList>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Assigned: Story = {};

export const StagedRemoval: Story = {
  args: { defaultSelectedIds: ['ew'] },
};

export const StagedAddition: Story = {
  args: { defaultSelectedIds: ['ew', 'red', 'oob'] },
};

export const Mixed: Story = {
  args: { defaultSelectedIds: ['red', 'oob', 'green'] },
};

export const Empty: Story = {
  args: { assigned: [] },
};
