import type { Meta, StoryObj } from '@storybook/react-vite';

import { withRouter } from '../../lib/decorators';
import { ComponentsAtAGlance } from './components-at-a-glance';

const meta = {
  title: 'Overview/All Components',
  component: ComponentsAtAGlance,
  decorators: [withRouter],
  parameters: { layout: 'fullscreen', docs: { disable: true } },
  tags: ['!autodocs'],
} satisfies Meta<typeof ComponentsAtAGlance>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AllComponents: Story = {};
