import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Combobox, type ComboboxProps } from '../combobox';

const regions = [
  { value: 'us-east-1', label: 'us-east-1 · Ashburn' },
  { value: 'us-west-2', label: 'us-west-2 · Portland' },
];

function renderCombobox(props: Pick<ComboboxProps, 'options' | 'value'>) {
  return render(<Combobox {...props} setValue={() => {}} placeholder="Search regions…" />);
}

describe('Combobox trigger label', () => {
  it('keeps the picked label when server-filtered options exclude the selection', () => {
    const { rerender } = renderCombobox({ options: regions, value: 'us-west-2' });
    expect(screen.getByRole('combobox')).toHaveTextContent('us-west-2 · Portland');

    rerender(<Combobox options={[]} value="us-west-2" setValue={() => {}} placeholder="Search regions…" />);
    expect(screen.getByRole('combobox')).toHaveTextContent('us-west-2 · Portland');
  });

  it('shows the placeholder for a value whose label was never seen', () => {
    const { rerender } = renderCombobox({ options: regions, value: 'us-west-2' });
    rerender(<Combobox options={[]} value="us-east-1" setValue={() => {}} placeholder="Search regions…" />);
    expect(screen.getByRole('combobox')).toHaveTextContent('Search regions…');
  });
});
