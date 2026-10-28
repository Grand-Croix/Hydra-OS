import { TagChip } from '@repo/ui/components/tag-chip';
import type { Meta, StoryObj } from '@storybook/react-vite';

import { withRouter } from '../../lib/decorators';

const meta = {
  title: 'Domain/TagChip',
  component: TagChip,
  args: { to: '/', name: 'Cabling Red', color: 'ff0000' },
  decorators: [withRouter],
  parameters: {
    docs: {
      description: {
        component:
          'Link chip for a tag: tag icon, name, and a left bar in the tag color. Colors may be bare hex (NetBox) or `#`-prefixed. The app maps `tags[]` to these via `TagChips`, which adds the `/tags/$tagId` route and a `+N` overflow chip.',
      },
    },
  },
} satisfies Meta<typeof TagChip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const NoColor: Story = {
  args: { name: 'In-Band Management', color: undefined },
};

export const TagRow: Story = {
  render: () => (
    <div className="flex flex-wrap gap-1">
      <TagChip to="/" name="East West" color="2196f3" />
      <TagChip to="/" name="BMC Management" color="9e9e9e" />
      <TagChip to="/" name="Cabling Green" color="#4caf50" />
    </div>
  ),
};
