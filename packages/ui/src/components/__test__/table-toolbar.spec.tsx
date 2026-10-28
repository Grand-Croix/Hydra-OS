import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { TableToolbar } from '../table-toolbar';

function renderToolbar(search = '') {
  const onSearchChange = vi.fn();
  render(
    <TableToolbar search={search} onSearchChange={onSearchChange} searchLabel="Search servers">
      <div>filter pills</div>
    </TableToolbar>,
  );
  return { input: screen.getByRole('textbox', { name: 'Search servers' }), onSearchChange };
}

describe('TableToolbar', () => {
  it('renders children beside the search box', () => {
    renderToolbar();
    expect(screen.getByText('filter pills')).toBeInTheDocument();
  });

  it('reports typed search text', () => {
    const { input, onSearchChange } = renderToolbar();
    fireEvent.change(input, { target: { value: 'gpu' } });
    expect(onSearchChange).toHaveBeenCalledWith('gpu');
  });

  it('focuses the search box on slash and blurs it on escape', () => {
    const { input } = renderToolbar();
    fireEvent.keyDown(document.body, { key: '/' });
    expect(input).toHaveFocus();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input).not.toHaveFocus();
  });

  it('ignores slash while typing in another field', () => {
    const { input } = renderToolbar();
    const other = document.createElement('input');
    document.body.appendChild(other);
    other.focus();
    fireEvent.keyDown(other, { key: '/' });
    expect(input).not.toHaveFocus();
    other.remove();
  });

  it('clears the search with the clear button', () => {
    const { onSearchChange } = renderToolbar('gpu');
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(onSearchChange).toHaveBeenCalledWith('');
  });
});
