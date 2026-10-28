import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { SummaryRow } from '../detail-section';

describe('SummaryRow', () => {
  it.each([null, undefined, ''])('renders the em dash for %j', (value) => {
    render(<SummaryRow label="Serial">{value}</SummaryRow>);
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('renders zero as a value', () => {
    render(<SummaryRow label="Count">{0}</SummaryRow>);
    expect(screen.getByText('0')).toBeInTheDocument();
  });
});
