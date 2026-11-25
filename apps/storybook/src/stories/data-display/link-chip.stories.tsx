import { SummaryRow } from '@repo/ui/components/detail-section';
import { Chip, LinkChip } from '@repo/ui/components/link-chip';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { EthernetPort, Factory, MapPin, Network, Rows3, Tag, Warehouse } from 'lucide-react';

import { withRouter } from '../../lib/decorators';

const meta = {
  title: 'Data Display/LinkChip',
  component: LinkChip,
  args: { to: '/', icon: Warehouse, label: 'us-east-1' },
  decorators: [withRouter],
  parameters: {
    docs: {
      description: {
        component:
          'Link chip for a foreign key: icon + label, navigates to the target detail page. `Chip` is the muted, non-navigating twin for entities whose page does not exist yet. The app wraps both in `EntityChip`, which picks icon and route from a `kind`. Inside a `SummaryRow` (detail cards, side panels) a chip renders as plain linked text; tables keep the chip.',
      },
    },
  },
} satisfies Meta<typeof LinkChip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithSecondary: Story = {
  args: { icon: Rows3, label: 'R12', secondary: 'U36 Front' },
};

export const NoPageYet: Story = {
  render: () => <Chip icon={Factory} label="Supermicro" />,
};

export const InAParagraph: Story = {
  render: () => (
    <p className="text-sm">
      Interface <LinkChip to="/" icon={EthernetPort} label="swp12" /> on{' '}
      <LinkChip to="/" icon={Network} label="leaf-03" /> carries <LinkChip to="/" icon={MapPin} label="10.0.4.12/24" />{' '}
      and is tagged <LinkChip to="/" icon={Tag} label="production" />.
    </p>
  ),
};

export const InSummaryRow: Story = {
  render: () => (
    <div className="w-[420px] px-2">
      <SummaryRow label="Zone">
        <LinkChip to="/" icon={Warehouse} label="us-east-1" />
      </SummaryRow>
      <SummaryRow label="Rack">
        <LinkChip to="/" icon={Rows3} label="R12" secondary="U36 Front" />
      </SummaryRow>
      <SummaryRow label="Manufacturer">
        <Chip icon={Factory} label="Supermicro" />
      </SummaryRow>
    </div>
  ),
};
