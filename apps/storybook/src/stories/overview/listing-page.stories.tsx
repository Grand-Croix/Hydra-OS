import type { Meta, StoryObj } from '@storybook/react-vite';

import { withRouter } from '../../lib/decorators';
import { EmptyListingPage, ListingPage } from './listing-page';

const meta = {
  title: 'Overview/Listing Page',
  component: ListingPage,
  decorators: [withRouter],
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof ListingPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Empty: Story = { render: () => <EmptyListingPage /> };
