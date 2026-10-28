import { COLOR_PALETTE, ColorPicker } from '@repo/ui/components/color-picker';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

function Controlled({ initial = '' }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <div className="w-80 space-y-3">
      <ColorPicker value={value} onChange={setValue} />
      <p className="text-text-muted font-mono text-xs">value: {value || '(empty)'}</p>
    </div>
  );
}

const meta = {
  title: 'Forms/Primitives/ColorPicker',
  component: ColorPicker,
  args: { value: 'f44336', onChange: fn() },
  parameters: {
    docs: {
      description: {
        component: `Saturation/brightness canvas, hue slider, eyedropper (Chromium), editable hex, and NetBox's ${COLOR_PALETTE.length} palette colors as presets. The value is bare lowercase hex ("f44336"), the form NetBox stores and imports; a leading "#" is tolerated on input. Empty string means no color. No alpha: every color column in the schema is a 6-digit hex.`,
      },
    },
  },
  decorators: [
    (Story) => (
      <div className="w-80">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ColorPicker>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Empty: Story = {
  args: { value: '' },
};

export const CustomHex: Story = {
  args: { value: '1e90ff' },
};

export const Disabled: Story = {
  args: { disabled: true },
};

export const Invalid: Story = {
  args: { value: '', 'aria-invalid': true },
};

export const Interactive: Story = {
  render: () => <Controlled initial="2196f3" />,
};
