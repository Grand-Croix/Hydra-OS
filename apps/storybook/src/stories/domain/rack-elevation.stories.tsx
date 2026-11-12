import {
  RackElevation,
  type RackElevationDeviceView,
  type RackElevationMountedView,
  type RackElevationTone,
} from '@repo/ui/components/rack-elevation';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Network, Paintbrush, RectangleEllipsis, Server, Snowflake, Zap, type LucideIcon } from 'lucide-react';
import { fn } from 'storybook/test';

import { withRouter } from '../../lib/decorators';

const device = (
  id: string,
  icon: LucideIcon,
  tone: RackElevationTone,
  onSelect?: () => void,
): RackElevationDeviceView => ({ id, label: id, icon, tone, face: 'FRONT', link: { to: '/' }, onSelect });

const mounted = (view: RackElevationDeviceView, bottomUnit: number, spanU = 1): RackElevationMountedView => ({
  ...view,
  bottomUnit,
  spanU,
});

const devices = [
  ...[1, 3, 5, 7].map((bottomUnit, index) => mounted(device(`gpu-0${index + 1}`, Server, 'compute'), bottomUnit, 2)),
  mounted(device('leaf-01', Network, 'network', fn()), 42),
  mounted(device('leaf-02', Network, 'network', fn()), 41),
  mounted(device('pp-a', RectangleEllipsis, 'passive'), 40),
  mounted(device('brush-a', Paintbrush, 'passive'), 39),
];

const zeroU: RackElevationDeviceView[] = [
  { ...device('pdu-a', Zap, 'power', fn()), face: 'REAR' },
  { ...device('cdu-a', Snowflake, 'cooling'), face: 'REAR' },
];

const meta = {
  title: 'Domain/RackElevation',
  component: RackElevation,
  decorators: [withRouter],
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component:
          'Rack elevation for the rack Elevation tab and every device Rack tab. Front and rear faces sit side by side (view selector: both, front, rear), units bottom-up from `startingUnit`, one chip per device spanning its units, colored by role. Hover shows the units and face. A chip is a real link; when it has `onSelect`, a plain click opens the side panel and a double-click navigates. Devices racked without a unit (vertical PDUs, CDUs) sit in the 0U strip. `highlightDeviceId` outlines one device.',
      },
    },
  },
  args: { startingUnit: 1, heightU: 42, devices, zeroU },
} satisfies Meta<typeof RackElevation>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FortyTwoU: Story = { name: '42U, empty rear face' };

export const HighlightedDevice: Story = { args: { highlightDeviceId: 'gpu-02' } };

export const HalfHeightRack: Story = {
  args: {
    startingUnit: 1,
    heightU: 12,
    devices: devices.filter((view) => view.bottomUnit <= 12),
    zeroU: [],
  },
};

export const Loading: Story = { args: { isPending: true } };
