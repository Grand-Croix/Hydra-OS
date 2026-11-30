import { AsciiLogo, AsciiLogoCompact } from '@repo/ui/ascii-logo';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  title: 'Branding/AsciiLogo',
  component: AsciiLogo,
  parameters: {
    docs: {
      description: {
        component:
          'ASCII wordmark rendered from the configured brand art, or `HYDRA_ASCII_LOGOS` when ' +
          'no brand is set. When `logoIndex` is omitted the component picks a random variant ' +
          'on mount, so stories pin an explicit index to stay deterministic.',
      },
    },
  },
} satisfies Meta<typeof AsciiLogo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { logoIndex: 0 },
};

export const Compact: Story = {
  render: (args) => <AsciiLogoCompact {...args} />,
  args: { logoIndex: 0 },
};

export const SideBySide: Story = {
  render: () => (
    <div className="flex flex-col gap-8">
      <div>
        <p className="text-text-muted mb-2 font-mono text-xs">AsciiLogo</p>
        <AsciiLogo logoIndex={0} />
      </div>
      <div>
        <p className="text-text-muted mb-2 font-mono text-xs">AsciiLogoCompact</p>
        <AsciiLogoCompact logoIndex={0} />
      </div>
    </div>
  ),
};
