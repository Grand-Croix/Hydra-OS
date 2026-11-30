import { HydraOsLogo } from '@repo/ui/hydra-os-logo';
import { LogoMark } from '@repo/ui/logo';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  title: 'Branding/Logo',
  component: HydraOsLogo,
  parameters: {
    docs: {
      description: {
        component:
          'Hydra OS wordmark SVG, the default brand logo. All paths fill with `currentColor`; the built-in ' +
          '`.logo-colored` class (base layer) sets `color: var(--color-accent)`, so a text ' +
          'color utility passed via `className` overrides it.',
      },
    },
  },
} satisfies Meta<typeof HydraOsLogo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => <HydraOsLogo className="h-10 w-auto" />,
};

export const Sizes: Story = {
  render: () => (
    <div className="flex flex-col items-start gap-6">
      <div className="flex items-center gap-4">
        <span className="text-text-muted w-12 font-mono text-xs">h-6</span>
        <HydraOsLogo className="h-6 w-auto" />
      </div>
      <div className="flex items-center gap-4">
        <span className="text-text-muted w-12 font-mono text-xs">h-10</span>
        <HydraOsLogo className="h-10 w-auto" />
      </div>
      <div className="flex items-center gap-4">
        <span className="text-text-muted w-12 font-mono text-xs">h-16</span>
        <HydraOsLogo className="h-16 w-auto" />
      </div>
    </div>
  ),
};

export const ColoredVsCurrentColor: Story = {
  render: () => (
    <div className="flex flex-col items-start gap-6">
      <div className="flex items-center gap-4">
        <span className="text-text-muted w-32 font-mono text-xs">.logo-colored</span>
        <HydraOsLogo className="h-10 w-auto" />
      </div>
      <div className="flex items-center gap-4">
        <span className="text-text-muted w-32 font-mono text-xs">text-text-primary</span>
        <HydraOsLogo className="text-text-primary h-10 w-auto" />
      </div>
      <div className="flex items-center gap-4">
        <span className="text-text-muted w-32 font-mono text-xs">text-text-muted</span>
        <HydraOsLogo className="text-text-muted h-10 w-auto" />
      </div>
    </div>
  ),
};

export const Mark: Story = {
  render: () => <LogoMark className="h-10 w-auto" />,
};
