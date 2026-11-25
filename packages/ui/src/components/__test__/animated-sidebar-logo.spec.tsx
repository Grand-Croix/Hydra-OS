import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { configureUiBrand, resetUiBrandForTests } from '../../lib/brand';
import { AnimatedSidebarLogo } from '../logos/animated-sidebar-logo';

const TestLogo = () => <svg data-testid="brand-logo" />;

describe('AnimatedSidebarLogo', () => {
  afterEach(() => {
    resetUiBrandForTests();
  });

  it('shows the default wordmark when no brand is configured', () => {
    const { container } = render(<AnimatedSidebarLogo />);
    expect(container.querySelector('svg[viewBox="0 0 1290 352"]')).toBeInTheDocument();
  });

  it('shows the configured brand logo', () => {
    configureUiBrand({ name: 'Test', Logo: TestLogo, ascii: ['TEST'] });
    const { container } = render(<AnimatedSidebarLogo />);
    expect(screen.getByTestId('brand-logo')).toBeInTheDocument();
    expect(container.querySelector('svg[viewBox="0 0 1290 352"]')).not.toBeInTheDocument();
  });

  it('collapses to B when no brand is configured', () => {
    render(<AnimatedSidebarLogo collapsed />);
    expect(screen.getByText('B')).toBeInTheDocument();
  });

  it('collapses to B when only a brand name is configured', () => {
    configureUiBrand({ name: 'Hydra' });
    render(<AnimatedSidebarLogo collapsed />);
    expect(screen.getByText('B')).toBeInTheDocument();
  });

  it('collapses to the brand initial when a brand logo is configured', () => {
    configureUiBrand({ name: 'Test', Logo: TestLogo });
    render(<AnimatedSidebarLogo collapsed />);
    expect(screen.getByText('T')).toBeInTheDocument();
  });
});
