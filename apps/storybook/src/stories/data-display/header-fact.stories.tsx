import { HeaderFact, HeaderFactCopy, HeaderFactExternal, HeaderFactLink } from '@repo/ui/components/header-fact';
import { HeaderFacts } from '@repo/ui/components/page-header';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { CircuitBoard, Cpu, EthernetPort, Hash, MapPinned, Rows3, Warehouse } from 'lucide-react';

import { withRouter } from '../../lib/decorators';

const meta = {
  title: 'Data Display/HeaderFact',
  component: HeaderFact,
  args: { label: 'Serial', icon: Hash, children: 'SN-4471-0928' },
  decorators: [withRouter],
  render: (args) => (
    <HeaderFacts>
      <HeaderFact {...args} />
    </HeaderFacts>
  ),
  parameters: {
    docs: {
      description: {
        component:
          "Fact box for a detail page header: uppercase label over an icon and a value. Pass the boxes as `PageHeader`'s `facts` (variant `detail`), which joins them into one strip. `HeaderFactLink` makes the whole box the link for a foreign key (never a chip inside a box); `HeaderFactCopy` copies its value on click; `HeaderFactExternal` opens an outside URL in a new tab. The app wraps `HeaderFactLink` in `EntityFact`, built with `createEntityFact` from the same kind table as `EntityChip`. A page shows at most six facts, which fit one line on a 1440px screen. An empty value renders no box at all.",
      },
    },
  },
} satisfies Meta<typeof HeaderFact>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Strip: Story = {
  render: () => (
    <HeaderFacts>
      <HeaderFactLink to="/" label="Model" icon={Cpu}>
        Dell PowerEdge R760 · 2U
      </HeaderFactLink>
      <HeaderFactLink to="/" label="Zone" icon={Warehouse}>
        Andro
      </HeaderFactLink>
      <HeaderFactLink to="/" label="Rack" icon={Rows3}>
        9-122-141-DH.1D-X.097-Y.080 · U9 Front
      </HeaderFactLink>
      <HeaderFact label="Serial" icon={Hash}>
        SN-4471-0928
      </HeaderFact>
      <HeaderFact label="Interfaces" icon={EthernetPort}>
        8 (6 mgmt)
      </HeaderFact>
      <HeaderFactCopy label="BMC" icon={CircuitBoard} value="10.40.0.17" />
    </HeaderFacts>
  ),
};

export const EmptyValues: Story = {
  render: () => (
    <HeaderFacts>
      <HeaderFactLink to="/" label="Zone" icon={Warehouse}>
        Andro
      </HeaderFactLink>
      <HeaderFact label="Asset tag" icon={Hash}>
        {null}
      </HeaderFact>
      <HeaderFactCopy label="BMC" icon={CircuitBoard} value={null} />
      <HeaderFact label="Serial" icon={Hash}>
        SN-4471-0928
      </HeaderFact>
    </HeaderFacts>
  ),
};

export const LongValue: Story = {
  args: { label: 'Health', children: 'Last checked 4 min ago. All checks passing. BMC ok.' },
};

export const External: Story = {
  render: () => (
    <HeaderFacts>
      <HeaderFactExternal href="https://www.openstreetmap.org/?mlat=37.77&mlon=-122.42" label="Map" icon={MapPinned}>
        37.77, -122.42
      </HeaderFactExternal>
    </HeaderFacts>
  ),
};
