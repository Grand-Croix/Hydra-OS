import { ChevronDown, ChevronRight } from 'lucide-react';
import * as React from 'react';
import { Skeleton } from './skeleton';
import { isFromRowControl, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './table';
import { cn } from './utils';

export interface PrefixTreeItem<T> {
  id: string;
  childCount: number;
  /** Absent when the server cut the tree off at this node; `useChildren` then loads it on expand. */
  children?: T[];
}

export interface PrefixTreeColumn<T> {
  id: string;
  header: string;
  cell: (node: T) => React.ReactNode;
  className?: string;
}

interface PrefixTreeProps<T extends PrefixTreeItem<T>> {
  nodes: T[];
  /** First column, indented by depth: the prefix chip. */
  renderPrefix: (node: T) => React.ReactNode;
  columns: PrefixTreeColumn<T>[];
  /** Loads the children of a node the server did not expand. */
  useChildren?: (id: string) => { nodes: T[] | undefined; isPending: boolean };
  onSelect?: (node: T) => void;
  /** Highlights one row, e.g. the prefix whose page this tree sits on. */
  activeId?: string;
  /** Levels open on first render. */
  expandedDepth?: number;
  emptyMessage?: string;
}

interface RowsProps<T extends PrefixTreeItem<T>> extends Omit<PrefixTreeProps<T>, 'emptyMessage'> {
  level: number;
  expanded: ReadonlySet<string>;
  toggle: (id: string) => void;
}

function LazyRows<T extends PrefixTreeItem<T>>({
  parentId,
  useChildren,
  ...props
}: RowsProps<T> & { parentId: string; useChildren: NonNullable<RowsProps<T>['useChildren']> }) {
  const { nodes, isPending } = useChildren(parentId);
  if (isPending || !nodes) {
    return (
      <TableRow>
        <TableCell colSpan={props.columns.length + 1}>
          <Skeleton className="h-5 w-48" style={{ marginLeft: props.level * 20 }} />
        </TableCell>
      </TableRow>
    );
  }
  return <Rows {...props} useChildren={useChildren} nodes={nodes} />;
}

function Rows<T extends PrefixTreeItem<T>>(props: RowsProps<T>) {
  const { nodes, level, expanded, toggle, renderPrefix, columns, useChildren, onSelect, activeId } = props;
  return nodes.map((node) => {
    const open = expanded.has(node.id);
    const canExpand = node.childCount > 0 && (node.children !== undefined || useChildren !== undefined);
    const Chevron = open ? ChevronDown : ChevronRight;
    return (
      <React.Fragment key={node.id}>
        <TableRow
          data-state={node.id === activeId ? 'selected' : undefined}
          className={cn(onSelect && 'cursor-pointer')}
          tabIndex={onSelect ? 0 : undefined}
          aria-selected={onSelect ? node.id === activeId : undefined}
          onClick={(event) => {
            if (onSelect && !isFromRowControl(event.target)) onSelect(node);
          }}
          onKeyDown={(event) => {
            if (!onSelect || (event.key !== 'Enter' && event.key !== ' ') || isFromRowControl(event.target)) return;
            event.preventDefault();
            onSelect(node);
          }}
        >
          <TableCell>
            <div className="flex items-center gap-1" style={{ paddingLeft: level * 20 }}>
              {canExpand ? (
                <button
                  type="button"
                  aria-label={open ? 'Collapse' : 'Expand'}
                  aria-expanded={open}
                  className="text-text-muted hover:text-text-primary rounded p-0.5"
                  onClick={() => toggle(node.id)}
                >
                  <Chevron className="h-4 w-4" />
                </button>
              ) : (
                <span className="w-5 shrink-0" />
              )}
              {renderPrefix(node)}
            </div>
          </TableCell>
          {columns.map((column) => (
            <TableCell key={column.id} className={column.className}>
              {column.cell(node)}
            </TableCell>
          ))}
        </TableRow>
        {open && node.children && <Rows {...props} nodes={node.children} level={level + 1} />}
        {open && !node.children && useChildren && (
          <LazyRows {...props} useChildren={useChildren} parentId={node.id} level={level + 1} />
        )}
      </React.Fragment>
    );
  });
}

function openIds<T extends PrefixTreeItem<T>>(nodes: T[], depth: number): string[] {
  if (depth <= 0) return [];
  return nodes.flatMap((node) => (node.children ? [node.id, ...openIds(node.children, depth - 1)] : []));
}

/** Indented prefix hierarchy: a chevron opens a node, and nodes past the server's depth load their subtree on open. */
export function PrefixTree<T extends PrefixTreeItem<T>>({
  nodes,
  expandedDepth = 1,
  emptyMessage = 'No prefixes.',
  ...props
}: PrefixTreeProps<T>) {
  const [expanded, setExpanded] = React.useState<ReadonlySet<string>>(() => new Set(openIds(nodes, expandedDepth)));
  const toggle = (id: string) =>
    setExpanded((previous) => {
      const next = new Set(previous);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Prefix</TableHead>
          {props.columns.map((column) => (
            <TableHead key={column.id} className={column.className}>
              {column.header}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {nodes.length === 0 ? (
          <TableRow>
            <TableCell colSpan={props.columns.length + 1} className="text-text-muted h-24 text-center">
              {emptyMessage}
            </TableCell>
          </TableRow>
        ) : (
          <Rows {...props} nodes={nodes} level={0} expanded={expanded} toggle={toggle} />
        )}
      </TableBody>
    </Table>
  );
}
