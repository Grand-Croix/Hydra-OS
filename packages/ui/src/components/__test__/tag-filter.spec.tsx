import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { TagFilter } from '../tag-filter';

Element.prototype.scrollIntoView = vi.fn();

const options = [
  { id: 'a', name: 'Cabling Red', color: 'ff0000', count: 38785 },
  { id: 'b', name: 'East West', color: null, count: 11244 },
];

describe('TagFilter', () => {
  it('lists tags with counts and toggles a selection', () => {
    const onChange = vi.fn();
    render(<TagFilter options={options} selected={['b']} onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: 'Filter by tag' }));
    expect(screen.getByText('38,785')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Cabling Red'));
    expect(onChange).toHaveBeenCalledWith(['b', 'a']);

    fireEvent.click(screen.getByText('East West'));
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it('shows the selection count on the trigger and clears it', () => {
    const onChange = vi.fn();
    render(<TagFilter options={options} selected={['a', 'b']} onChange={onChange} />);

    expect(screen.getByRole('button', { name: 'Filter by tag' })).toHaveTextContent('2');
    fireEvent.click(screen.getByRole('button', { name: 'Filter by tag' }));
    fireEvent.click(screen.getByText('Clear tags'));
    expect(onChange).toHaveBeenCalledWith([]);
  });
});
