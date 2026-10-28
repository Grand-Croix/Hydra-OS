import { Badge } from '@repo/ui/components/badge';
import { ChipAnchor } from '@repo/ui/components/link-chip';
import { PrefixTree, type PrefixTreeColumn } from '@repo/ui/components/prefix-tree';
import { UtilizationBar } from '@repo/ui/components/utilization-bar';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Network, Route } from 'lucide-react';

interface Node {
  id: string;
  prefix: string;
  vrf: string | null;
  status: string;
  percent: number | null;
  used: number;
  childCount: number;
  children?: Node[];
}

const node = (id: string, prefix: string, percent: number, used: number, children?: Node[], childCount?: number) => ({
  id,
  prefix,
  vrf: 'blue',
  status: 'ACTIVE',
  percent,
  used,
  childCount: childCount ?? children?.length ?? 0,
  children,
});

const NODES: Node[] = [
  node('mgmt', '10.20.0.0/16', 3.2, 2090, [
    node('oob', '10.20.0.0/24', 62.6, 159, [
      node('oob-pdu', '10.20.0.0/27', 80, 24),
      node('oob-ipmi', '10.20.0.64/26', 96.8, 60),
    ]),
    node('bmc', '10.20.4.0/22', 18.4, 188),
    node('later', '10.20.8.0/22', 0, 0, undefined, 3),
  ]),
  node('public', '203.0.113.0/24', 41.7, 106, []),
];

const COLUMNS: PrefixTreeColumn<Node>[] = [
  {
    id: 'vrf',
    header: 'VRF',
    cell: (row) => (row.vrf ? <ChipAnchor icon={Route} label={row.vrf} href="#" /> : '—'),
  },
  { id: 'status', header: 'Status', cell: (row) => <Badge variant="success">{row.status}</Badge> },
  {
    id: 'utilization',
    header: 'Utilization',
    className: 'w-56',
    cell: (row) => <UtilizationBar percent={row.percent} />,
  },
  { id: 'ips', header: 'IPs', className: 'text-right', cell: (row) => row.used },
];

const meta = {
  title: 'Data Display/PrefixTree',
  component: PrefixTree<Node>,
  parameters: {
    docs: {
      description: {
        component:
          'Prefix hierarchy nested by CIDR containment. The chevron opens a node; a node the server cut off at the depth limit loads its subtree through `useChildren` when opened.',
      },
    },
  },
  args: {
    nodes: NODES,
    columns: COLUMNS,
    expandedDepth: 2,
    renderPrefix: (row: Node) => <ChipAnchor icon={Network} label={row.prefix} href="#" />,
    useChildren: () => ({
      nodes: [node('lazy-a', '10.20.8.0/24', 12, 30), node('lazy-b', '10.20.9.0/24', 0, 0)],
      isPending: false,
    }),
  },
} satisfies Meta<typeof PrefixTree<Node>>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ThreeLevels: Story = {};

export const HighlightedRow: Story = {
  args: { activeId: 'oob' },
};

export const Collapsed: Story = {
  args: { expandedDepth: 0 },
};

export const Empty: Story = {
  args: { nodes: [], emptyMessage: 'Pick a VRF or zone to see its prefixes.' },
};
