import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';

const meta = {
  title: 'Data Display/MetadataFacts',
  component: MetadataFacts,
  args: {
    id: '0b7c4d2e-1f3a-4c5b-9d8e-7a6f5e4d3c2b',
    createdAt: '2026-03-18T14:05:00.000Z',
    updatedAt: '2026-09-01T09:30:00.000Z',
  },
  parameters: {
    docs: {
      description: {
        component:
          'Body of the Metadata tab, always the last tab on a detail page. Holds the record id, related ids the page does not show as chips, and created/updated timestamps. UUIDs appear nowhere else on the page. Never render it as a collapsible card under another tab.',
      },
    },
  },
  decorators: [(Story) => <div className="w-[480px]">{Story()}</div>],
} satisfies Meta<typeof MetadataFacts>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas, args }) => {
    await expect(canvas.getByText(args.id)).toBeVisible();
  },
};

export const WithRelatedIds: Story = {
  args: {
    related: [
      { label: 'Zone', id: '3f2a9c10-6d4b-4e8f-a1c2-9b8d7e6f5a4b' },
      { label: 'Organization', id: 'c1d2e3f4-a5b6-4c7d-8e9f-0a1b2c3d4e5f' },
      { label: 'Rear port', id: null },
    ],
  },
};

export const Decommissioned: Story = {
  args: { deletedAt: '2026-09-20T08:00:00.000Z' },
};
