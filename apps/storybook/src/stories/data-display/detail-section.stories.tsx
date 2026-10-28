import { Badge } from '@repo/ui/components/badge';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Clock, MapPin } from 'lucide-react';

const meta = {
  title: 'Data Display/DetailSection',
  component: SummaryRow,
  args: { label: 'Name', children: 'gpu-node-014' },
  parameters: {
    docs: {
      description: {
        component:
          '`SummaryRow` is the label/value row every detail card and side sheet uses; `null` or `undefined` children render the em dash. `DetailSection` groups rows under a rule and an uppercase icon title in side sheets.',
      },
    },
  },
  decorators: [(Story) => <div className="w-[420px]">{Story()}</div>],
} satisfies Meta<typeof SummaryRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Rows: Story = {
  render: () => (
    <>
      <SummaryRow label="Name">gpu-node-014</SummaryRow>
      <SummaryRow label="Status">
        <Badge variant="success">Active</Badge>
      </SummaryRow>
      <SummaryRow label="Height">42U</SummaryRow>
    </>
  ),
};

export const NullFallback: Story = {
  render: () => (
    <>
      <SummaryRow label="Description">{null}</SummaryRow>
      <SummaryRow label="Serial" nullFallback="not recorded">
        {undefined}
      </SummaryRow>
    </>
  ),
};

export const Sections: Story = {
  render: () => (
    <div className="space-y-4">
      <DetailSection icon={MapPin} title="Location">
        <SummaryRow label="Region">US East</SummaryRow>
        <SummaryRow label="Timezone">America/New_York</SummaryRow>
      </DetailSection>
      <DetailSection icon={Clock} title="Timestamps">
        <SummaryRow label="Created">Mar 18, 2026, 2:05 PM</SummaryRow>
        <SummaryRow label="Updated">Sep 1, 2026, 9:30 AM</SummaryRow>
      </DetailSection>
    </div>
  ),
};
