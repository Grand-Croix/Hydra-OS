import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PrefixTree } from '../prefix-tree';

interface Node {
  id: string;
  prefix: string;
  childCount: number;
  children?: Node[];
}

const nodes: Node[] = [{ id: 'p-1', prefix: '10.0.0.0/8', childCount: 0, children: [] }];

function renderTree(onSelect = vi.fn()) {
  render(
    <PrefixTree
      nodes={nodes}
      renderPrefix={(node) => <a href={`/prefixes/${node.id}`}>{node.prefix}</a>}
      columns={[]}
      onSelect={onSelect}
      activeId="p-1"
    />,
  );
  const row = screen.getByText('10.0.0.0/8').closest('tr');
  if (!row) throw new Error('prefix row not rendered');
  return { onSelect, row };
}

describe('PrefixTree keyboard selection', () => {
  it('makes a selectable row focusable and announces the active row', () => {
    const { row } = renderTree();
    expect(row).toHaveAttribute('tabindex', '0');
    expect(row).toHaveAttribute('aria-selected', 'true');
  });

  it('selects the row on Enter and Space', () => {
    const { onSelect, row } = renderTree();
    fireEvent.keyDown(row, { key: 'Enter' });
    fireEvent.keyDown(row, { key: ' ' });
    expect(onSelect).toHaveBeenCalledTimes(2);
    expect(onSelect).toHaveBeenCalledWith(nodes[0]);
  });

  it('leaves keys on the row link and other keys alone', () => {
    const { onSelect, row } = renderTree();
    fireEvent.keyDown(screen.getByText('10.0.0.0/8'), { key: 'Enter' });
    fireEvent.keyDown(row, { key: 'a' });
    expect(onSelect).not.toHaveBeenCalled();
  });
});
