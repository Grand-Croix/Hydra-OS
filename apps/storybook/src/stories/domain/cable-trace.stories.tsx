import { Badge } from '@repo/ui/components/badge';
import { CableTracePath, CableTraceSummary } from '@repo/ui/components/cable-trace';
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
          'Cable trace page body: `CableTraceSummary` goes in the `PageHeader` meta row (completion badge, segment count, total length), `CableTracePath` lists one row per cable (device › port — cable — port ‹ device) with patch-panel and circuit hops as muted rows in between. The cable chip is a `ChipButton` that opens the cable side panel; every other chip links to its object.',
      },
    },
  },
  args: { segments: [], hops: [] },
} satisfies Meta<typeof CableTracePath>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Direct: Story = {
  render: () => (
    <div className="space-y-4">
      <div className="text-text-muted flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-sm">
        <CableTraceSummary complete segmentCount={1} length="3 m / 9.84 ft" />
      </div>
      <CableTracePath
        segments={[
          { key: 'c1', near: end('gpu-01', 'eth0'), cable: cable('C-0042', '3 m'), far: end('leaf-01', 'swp12') },
        ]}
        hops={[]}
      />
    </div>
  ),
};

export const ThroughPatchPanel: Story = {
  render: () => (
    <div className="space-y-4">
      <div className="text-text-muted flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-sm">
        <CableTraceSummary complete segmentCount={2} length="5.05 m / 16.56 ft" />
      </div>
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
    </div>
  ),
};

const circuitSide = (cid: string, side: string) => ({
  device: <LinkChip to="/" icon={Spline} label={cid} />,
  port: <Chip icon={CircleDot} label={`Side ${side}`} />,
});

export const ThroughCircuit: Story = {
  render: () => (
    <div className="space-y-4">
      <div className="text-text-muted flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-sm">
        <CableTraceSummary complete segmentCount={2} length="6 m / 19.69 ft" />
      </div>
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
    </div>
  ),
};

export const Incomplete: Story = {
  render: () => (
    <div className="space-y-4">
      <div className="text-text-muted flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-sm">
        <CableTraceSummary complete={false} segmentCount={1} length={null} />
      </div>
      <CableTracePath
        segments={[{ key: 'c1', near: end('gpu-01', 'ipmi0'), cable: <Chip icon={Cable} label="#185" />, far: null }]}
        hops={[]}
      />
    </div>
  ),
};

export const NotCabled: Story = {};
