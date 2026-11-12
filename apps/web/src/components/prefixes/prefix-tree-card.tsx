import type { PrefixTreeNode, PrefixTreeQuery } from '@repo/api-client';
import { useUrlPanel } from '@repo/domain-ui/hooks/use-url-panel';
import { Card, CardContent } from '@repo/ui/components/card';
import { PrefixTree, type PrefixTreeColumn } from '@repo/ui/components/prefix-tree';
import { Skeleton } from '@repo/ui/components/skeleton';
import { UtilizationBar } from '@repo/ui/components/utilization-bar';
import type { ReactNode } from 'react';
import { EntityChip } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { SummaryChip } from '~/components/summary-chips';
import { IpamStatusBadge } from '~/components/vlans/vlan-cells';
import { tsr } from '~/lib/api';

const TREE_DEPTH = 3;

const COLUMNS: PrefixTreeColumn<PrefixTreeNode>[] = [
  { id: 'vrf', header: 'VRF', cell: (node) => <SummaryChip kind="vrf" summary={node.vrf} /> },
  { id: 'status', header: 'Status', cell: (node) => <IpamStatusBadge status={node.status} /> },
  {
    id: 'utilization',
    header: 'Utilization',
    className: 'w-56',
    cell: (node) => <UtilizationBar percent={node.utilization.percent} />,
  },
  { id: 'ips', header: 'IP addresses', className: 'text-right', cell: (node) => node.utilization.used },
];

type TreeScope = Omit<PrefixTreeQuery, 'depth'>;

function usePrefixTree(scope: TreeScope | null, depth: number) {
  const { data, isPending } = tsr.getPrefixTree.useQuery({
    queryKey: ['prefix-tree', scope, depth],
    queryData: { query: { ...scope, depth } },
    enabled: scope !== null,
  });
  return { nodes: data?.status === 200 ? data.body : undefined, isPending };
}

function useSubtree(rootId: string) {
  const { nodes, isPending } = usePrefixTree({ rootId }, TREE_DEPTH);
  return { nodes: nodes?.[0]?.children, isPending };
}

interface PrefixTreeCardProps {
  /** `null` until the caller has a VRF, zone or root to show; the card then shows `emptyMessage`. */
  scope: TreeScope | null;
  /** `CardHeader` for the detail page; the list page leaves the tree as the card's only content. */
  header?: ReactNode;
  /** Sits above the tree, like a table toolbar. */
  toolbar?: ReactNode;
  activeId?: string;
  emptyMessage?: string;
}

/** Prefix hierarchy of a VRF, a zone or one subtree; a row opens the prefix side panel. */
export function PrefixTreeCard({ scope, header, toolbar, activeId, emptyMessage }: PrefixTreeCardProps) {
  const { nodes, isPending } = usePrefixTree(scope, TREE_DEPTH);
  const panel = useUrlPanel();

  return (
    <>
      <Card>
        {header}
        <CardContent className="space-y-4">
          {toolbar}
          {scope !== null && isPending ? (
            <Skeleton className="h-48 w-full" />
          ) : (
            <PrefixTree
              key={JSON.stringify(scope)}
              nodes={nodes ?? []}
              columns={COLUMNS}
              renderPrefix={(node) => <EntityChip kind="prefix" id={node.id} label={node.prefix} />}
              useChildren={useSubtree}
              onSelect={(node) => panel.openPanel(node.id)}
              activeId={activeId ?? panel.panelId}
              expandedDepth={2}
              emptyMessage={emptyMessage}
            />
          )}
        </CardContent>
      </Card>
      <EntityPanel kind="prefix" id={panel.panelId} onClose={panel.closePanel} />
    </>
  );
}
