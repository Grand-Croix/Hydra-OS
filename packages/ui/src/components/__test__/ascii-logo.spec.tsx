import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { configureUiBrand, resetUiBrandForTests } from '../../lib/brand';
import { HYDRA_ASCII_LOGOS } from '../ascii-art/logos';
import { AsciiLogo, AsciiLogoCompact } from '../logos/ascii-logo';

const firstLine = HYDRA_ASCII_LOGOS[0].split('\n')[0];

describe.each([
  ['AsciiLogo', AsciiLogo],
  ['AsciiLogoCompact', AsciiLogoCompact],
])('%s', (_name, Component) => {
  afterEach(() => {
    resetUiBrandForTests();
  });

  it('renders the default ascii art when no brand is configured', () => {
    const { container } = render(<Component logoIndex={0} />);
    expect(container.querySelector('pre > div')?.textContent).toBe(firstLine);
  });

  it('renders the configured brand ascii art', () => {
    configureUiBrand({ ascii: ['TEST'] });
    render(<Component />);
    expect(screen.getByText('TEST')).toBeInTheDocument();
  });
});
