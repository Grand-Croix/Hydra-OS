import { Button } from '@repo/ui/components/button';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { FactCard } from '@repo/ui/components/fact-card';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MapPin, Pencil, Ruler } from 'lucide-react';
import { expect } from 'storybook/test';

const meta = {
  title: 'Data Display/FactCard',
  component: FactCard,
  args: {
    icon: Ruler,
    title: 'Dimensions',
    children: (
      <>
        <SummaryRow label="Height">42U</SummaryRow>
        <SummaryRow label="Starting unit">U1</SummaryRow>
      </>
    ),
  },
  parameters: {
    docs: {
      description: {
        component:
          'Small fact card for the overview tab of a detail page. Cards share a row in a `FactGrid` (two columns, three on 2xl); tables and long content go in full-width cards below. Rows are `SummaryRow`s: odd rows are shaded and a foreign key reads as linked text. The optional `action` is a ghost Edit button.',
      },
    },
  },
  decorators: [(Story) => <div className="w-[480px]">{Story()}</div>],
} satisfies Meta<typeof FactCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Dimensions')).toBeVisible();
  },
};

export const WithEditAction: Story = {
  args: {
    icon: MapPin,
    title: 'Rack',
    action: (
      <Button variant="ghost" size="sm" className="h-7 px-2">
        <Pencil className="mr-1 h-3 w-3" />
        Edit
      </Button>
    ),
    children: (
      <>
        <SummaryRow label="Facility ID">15</SummaryRow>
        <SummaryRow label="Serial">{null}</SummaryRow>
      </>
    ),
  },
};
