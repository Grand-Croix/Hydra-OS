import { Badge } from '@repo/ui/components/badge';
import { CableTracePath } from '@repo/ui/components/cable-trace';
import { Chip, ChipButton, LinkChip } from '@repo/ui/components/link-chip';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Cable, CircleDot, EthernetPort, HardDrive, PanelTop, Server, Spline } from 'lucide-react';

import { withRouter } from '../../lib/decorators';

const end = (device: string, port: string, icon = EthernetPort) => ({
  device: (
    <LinkChip
      to="/"
      icon={device.startsWith('pp') ? PanelTop : device.startsWith('leaf') ? HardDrive : Server}
      label={device}
    />
  ),
  port: <LinkChip to="/" icon={icon} label={port} />,
});

const cable = (label: string, length: string) => (
  <>
    <ChipButton icon={Cable} label={label} />
    <Badge variant="outline" size="sm">
      CAT6A
    </Badge>
    <span className="text-muted-foreground text-xs">{length}</span>
  </>
);

const meta = {
  title: 'Domain/CableTrace',
  component: CableTracePath,
  decorators: [withRouter],
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component:
          'Cable trace page body: the completion badge sits in the `PageHeader` meta and the segment count and total length are header fact boxes; `CableTracePath` lists one row per cable (device › port — cable — port ‹ device) with patch-panel and circuit hops as muted rows in between. The cable chip is a `ChipButton` that opens the cable side panel; every other chip links to its object.',
      },
    },
  },
  args: { segments: [], hops: [] },
} satisfies Meta<typeof CableTracePath>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Direct: Story = {
  render: () => (
    <CableTracePath
      segments={[
        { key: 'c1', near: end('gpu-01', 'eth0'), cable: cable('C-0042', '3 m'), far: end('leaf-01', 'swp12') },
      ]}
      hops={[]}
    />
  ),
};

export const ThroughPatchPanel: Story = {
  render: () => (
    <CableTracePath
      segments={[
        { key: 'c1', near: end('gpu-01', 'eth0'), cable: cable('C-0101', '2 m'), far: end('pp-a', 'front-7') },
        { key: 'c2', near: end('pp-a', 'rear-1'), cable: cable('C-0102', '10 ft'), far: end('leaf-01', 'swp7') },
      ]}
      hops={[
        {
          from: <LinkChip to="/" icon={EthernetPort} label="front-7" />,
          to: <LinkChip to="/" icon={EthernetPort} label="rear-1" />,
          detail: 'position 7',
        },
      ]}
    />
  ),
};

const circuitSide = (cid: string, side: string) => ({
  device: <LinkChip to="/" icon={Spline} label={cid} />,
  port: <Chip icon={CircleDot} label={`Side ${side}`} />,
});

export const ThroughCircuit: Story = {
  render: () => (
    <CableTracePath
      segments={[
        {
          key: 'c1',
          near: end('leaf-01', 'swp63'),
          cable: cable('XC-0201', '3 m'),
          far: circuitSide('CID-100', 'A'),
        },
        {
          key: 'c2',
          near: circuitSide('CID-100', 'Z'),
          cable: cable('XC-0202', '3 m'),
          far: end('leaf-21', 'swp63'),
        },
      ]}
      hops={[{ from: 'Side A', to: 'Side Z', detail: <LinkChip to="/" icon={Spline} label="CID-100" /> }]}
    />
  ),
};

export const Incomplete: Story = {
  render: () => (
    <CableTracePath
      segments={[{ key: 'c1', near: end('gpu-01', 'ipmi0'), cable: <Chip icon={Cable} label="#185" />, far: null }]}
      hops={[]}
    />
  ),
};

export const NotCabled: Story = {};
