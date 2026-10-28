import { Button } from '@repo/ui/components/button';
import { ButtonLink } from '@repo/ui/components/button-link';
import { ConnectionCard, ConnectionCell } from '@repo/ui/components/connection-card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu';
import { Chip, LinkChip } from '@repo/ui/components/link-chip';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Cable, EthernetPort, HardDrive, MoreHorizontal, Route } from 'lucide-react';
import { useState } from 'react';

import { withRouter } from '../../lib/decorators';

const cable = <LinkChip to="/" icon={Cable} label="C-0042" />;
const device = <Chip icon={HardDrive} label="leaf-01" />;
const port = <LinkChip to="/" icon={EthernetPort} label="swp12" />;

const trace = (
  <ButtonLink variant="outline" size="sm" to="/">
    <Route className="h-4 w-4" />
    Trace
  </ButtonLink>
);

function Actions({ cabled }: { cabled: boolean }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="h-8 w-8 p-0" aria-label="Connection actions">
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {cabled ? (
          <>
            <DropdownMenuItem>Mark planned</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-destructive">Disconnect</DropdownMenuItem>
          </>
        ) : (
          <DropdownMenuItem>Connect</DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const meta = {
  title: 'Domain/ConnectionCard',
  component: ConnectionCard,
  args: { pathStatus: 'complete', cableStatus: 'CONNECTED', cable, device, port, trace, actions: <Actions cabled /> },
  decorators: [withRouter],
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component:
          'Detail-page card for a port or interface cable: cable chip, far-end device and port chips, path status badge, optional "Mark connected" switch (interfaces only), action menu and trace link. Slots take chips so the app can pass `EntityChip`s; `ConnectionCell` is the one-line table form of the same data.',
      },
    },
  },
  render: (args) => (
    <div className="w-[480px]">
      <ConnectionCard {...args} />
    </div>
  ),
} satisfies Meta<typeof ConnectionCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Complete: Story = {};

export const FarEndMissing: Story = {
  args: { pathStatus: 'farEndMissing', device: undefined, port: undefined },
};

export const NotCabled: Story = {
  args: {
    pathStatus: 'notCabled',
    cable: undefined,
    device: undefined,
    port: undefined,
    cableStatus: null,
    actions: <Actions cabled={false} />,
  },
};

export const Planned: Story = {
  args: { cableStatus: 'PLANNED' },
};

function MarkConnectedDemo() {
  const [checked, setChecked] = useState(true);
  return (
    <div className="w-[480px]">
      <ConnectionCard
        pathStatus="notCabled"
        markConnected={{ checked, onCheckedChange: setChecked }}
        actions={<Actions cabled={false} />}
        trace={trace}
      />
    </div>
  );
}

export const WithMarkConnected: Story = {
  render: () => <MarkConnectedDemo />,
};

export const Cells: Story = {
  render: () => (
    <div className="flex flex-col gap-2 text-sm">
      <ConnectionCell pathStatus="complete" cable={cable} device={device} port={port} />
      <ConnectionCell pathStatus="farEndMissing" cable={cable} />
      <ConnectionCell pathStatus="notCabled" />
    </div>
  ),
};
