import { UtilizationBar } from '@repo/ui/components/utilization-bar';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  title: 'Data Display/UtilizationBar',
  component: UtilizationBar,
  parameters: {
    docs: {
      description: {
        component: 'Thin usage bar for table cells and fact cards: green below 75%, amber to 90%, red above.',
      },
    },
  },
  args: { percent: 42, className: 'w-64' },
  argTypes: {
    percent: { control: { type: 'range', min: 0, max: 100, step: 0.5 } },
  },
} satisfies Meta<typeof UtilizationBar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Thresholds: Story = {
  render: () => (
    <div className="w-64 space-y-3">
      {[12.5, 80, 96.09].map((percent) => (
        <UtilizationBar key={percent} percent={percent} />
      ))}
    </div>
  ),
};

export const CustomLabel: Story = {
  args: { percent: 50, label: '127 of 254' },
};

export const Unknown: Story = {
  args: { percent: null },
};
