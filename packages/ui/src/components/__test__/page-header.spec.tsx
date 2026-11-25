// Proves the detail header puts the description on the title row, between the title and the badges.
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { PageHeader } from '../page-header';

afterEach(cleanup);

describe('PageHeader', () => {
  it('puts the detail description between the title and the badges on the title row', () => {
    render(<PageHeader variant="detail" title="gpu-node-07" description="Rack A spare" meta={<span>Active</span>} />);
    const row = screen.getByRole('heading', { name: 'gpu-node-07' }).parentElement;
    expect(row).not.toBeNull();
    expect(Array.from(row?.children ?? [], (child) => child.textContent)).toEqual([
      'gpu-node-07',
      'Rack A spare',
      'Active',
    ]);
  });

  it('keeps the listing description under the title', () => {
    render(<PageHeader title="Servers" description="Every server in the fleet." />);
    const heading = screen.getByRole('heading', { name: 'Servers' });
    expect(heading.nextElementSibling).toHaveTextContent('Every server in the fleet.');
  });
});
