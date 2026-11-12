// The prefix list switches between table and tree with one header button, so its only tab strip is the listing tabs.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PrefixViewToggle } from '../prefix-view-toggle';

describe('PrefixViewToggle', () => {
  afterEach(cleanup);

  it('offers the tree from the table and switches to it', () => {
    const onChange = vi.fn();
    render(<PrefixViewToggle view="table" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tree view' }));
    expect(onChange).toHaveBeenCalledWith('tree');
  });

  it('offers the table from the tree and switches back', () => {
    const onChange = vi.fn();
    render(<PrefixViewToggle view="tree" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Table view' }));
    expect(onChange).toHaveBeenCalledWith('table');
  });
});
