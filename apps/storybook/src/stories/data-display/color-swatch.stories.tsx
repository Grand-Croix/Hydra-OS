import { ColorSwatch } from '@repo/ui/components/color-swatch';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  title: 'Data Display/ColorSwatch',
  component: ColorSwatch,
  args: { color: 'f44336' },
  parameters: {
    docs: {
      description: {
        component:
          'Color dot with its hex value for list cells and summary rows. Accepts bare hex (NetBox) or `#`-prefixed values; `compact` drops the text.',
      },
    },
  },
} satisfies Meta<typeof ColorSwatch>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Prefixed: Story = {
  args: { color: '#2196f3' },
};

export const Compact: Story = {
  args: { color: '4caf50', compact: true },
};
