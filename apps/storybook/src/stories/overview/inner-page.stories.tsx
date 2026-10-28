import type { Meta, StoryObj } from '@storybook/react-vite';

import { withRouter } from '../../lib/decorators';
import { InnerPage, LoadingInnerPage } from './inner-page';

const meta = {
  title: 'Overview/Inner Page',
  component: InnerPage,
  decorators: [withRouter],
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof InnerPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Loading: Story = { render: () => <LoadingInnerPage /> };
