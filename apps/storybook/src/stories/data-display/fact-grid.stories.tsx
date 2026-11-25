import { SummaryRow } from '@repo/ui/components/detail-section';
import { FactCard } from '@repo/ui/components/fact-card';
import { FactGrid, FactStack } from '@repo/ui/components/fact-grid';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Boxes, HardDrive, PackageOpen } from 'lucide-react';
import { expect } from 'storybook/test';

const meta = {
  title: 'Data Display/FactGrid',
  component: FactGrid,
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'Row of small `FactCard`s on a detail page: one column on phones, two from `sm`, three from `2xl`. Exactly two cards stay two halves on `2xl`, so no empty third column. `FactStack` stacks cards in one cell below `2xl` (a tall card beside two short ones) and spreads them into their own columns on `2xl`. Widen the canvas past 1536px to see three columns.',
      },
    },
  },
  args: {
    children: (
      <>
        <FactCard icon={HardDrive} title="Devices">
          <SummaryRow label="Server">7</SummaryRow>
          <SummaryRow label="Bridge">2</SummaryRow>
          <SummaryRow label="Switch">2</SummaryRow>
          <SummaryRow label="Router">2</SummaryRow>
        </FactCard>
        <FactCard icon={Boxes} title="Inventory">
          <SummaryRow label="Racks">1</SummaryRow>
          <SummaryRow label="Cables">24</SummaryRow>
          <SummaryRow label="Interfaces">30</SummaryRow>
        </FactCard>
        <FactCard icon={PackageOpen} title="Unracked devices">
          <SummaryRow label="Bridge">2</SummaryRow>
          <SummaryRow label="Switch">2</SummaryRow>
        </FactCard>
      </>
    ),
  },
  decorators: [(Story) => <div className="p-4">{Story()}</div>],
} satisfies Meta<typeof FactGrid>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Unracked devices')).toBeVisible();
  },
};

export const TwoCards: Story = {
  args: {
    children: (
      <>
        <FactCard icon={HardDrive} title="Identity">
          <SummaryRow label="Name">alpha-01</SummaryRow>
          <SummaryRow label="Serial">C4030BO32A50889</SummaryRow>
        </FactCard>
        <FactCard icon={Boxes} title="Location">
          <SummaryRow label="Zone">us-east-1</SummaryRow>
          <SummaryRow label="Rack">{null}</SummaryRow>
        </FactCard>
      </>
    ),
  },
};

export const WithStack: Story = {
  args: {
    children: (
      <>
        <FactCard icon={HardDrive} title="Devices">
          <SummaryRow label="Server">7</SummaryRow>
          <SummaryRow label="Bridge">2</SummaryRow>
          <SummaryRow label="Switch">2</SummaryRow>
          <SummaryRow label="Router">2</SummaryRow>
          <SummaryRow label="PDU">2</SummaryRow>
          <SummaryRow label="CDU">2</SummaryRow>
        </FactCard>
        <FactStack>
          <FactCard icon={Boxes} title="Inventory">
            <SummaryRow label="Racks">1</SummaryRow>
            <SummaryRow label="Cables">24</SummaryRow>
          </FactCard>
          <FactCard icon={PackageOpen} title="Unracked devices">
            <SummaryRow label="Bridge">2</SummaryRow>
          </FactCard>
        </FactStack>
      </>
    ),
  },
};
