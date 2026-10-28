import { prefixSize, prefixUtilizationPercent } from './prefix';

export type PrefixTreeNode<T> = Omit<T, 'parentId'> & {
  depth: number;
  /** Immediate children, counted even when `children` is cut off by the depth limit. */
  childCount: number;
  /** Omitted past the depth limit; fetch the subtree rooted at this node to expand it. */
  children?: PrefixTreeNode<T>[];
};

interface TreeRow {
  id: string;
  parentId: string | null;
}

/**
 * Nests prefix rows under their closest containing prefix. A row whose parent is outside the set becomes a root, so
 * a zone or subtree scope still yields a forest. `maxDepth` 1 returns the roots with their child counts only.
 */
export function buildPrefixTree<T extends TreeRow>(rows: T[], maxDepth: number): PrefixTreeNode<T>[] {
  const ids = new Set(rows.map((row) => row.id));
  const byParent = new Map<string | null, T[]>();
  for (const row of rows) {
    const parent = row.parentId !== null && ids.has(row.parentId) ? row.parentId : null;
    const siblings = byParent.get(parent);
    if (siblings) siblings.push(row);
    else byParent.set(parent, [row]);
  }

  const nest = ({ parentId: _parentId, ...row }: T, depth: number): PrefixTreeNode<T> => {
    const kids = byParent.get(row.id) ?? [];
    return {
      ...row,
      depth,
      childCount: kids.length,
      ...(depth < maxDepth ? { children: kids.map((kid) => nest(kid, depth + 1)) } : {}),
    };
  };
  return (byParent.get(null) ?? []).map((row) => nest(row, 1));
}

interface PrefixTreeSourceRow<S, R> extends TreeRow {
  prefix: string;
  status: S;
  role: R | null;
  vrfId: string | null;
  vrfName: string | null;
  zoneId: string | null;
  zoneName: string | null;
  usedCount: number;
}

const summary = (id: string | null, name: string | null) => (id && name ? { id, name } : null);

/** Tree read shape shared by the hub and admin prefix-tree endpoints. */
export function prefixTreeNodes<S, R>(rows: PrefixTreeSourceRow<S, R>[], maxDepth: number) {
  return buildPrefixTree(
    rows.map((row) => {
      const size = prefixSize(row.prefix);
      return {
        id: row.id,
        parentId: row.parentId,
        prefix: row.prefix,
        status: row.status,
        role: row.role,
        vrf: summary(row.vrfId, row.vrfName),
        zone: summary(row.zoneId, row.zoneName),
        utilization: { used: row.usedCount, size, percent: prefixUtilizationPercent(size, row.usedCount) },
      };
    }),
    maxDepth,
  );
}
