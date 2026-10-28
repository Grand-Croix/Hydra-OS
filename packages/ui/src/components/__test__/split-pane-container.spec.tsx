import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SplitPane } from '../split-pane';

describe('SplitPane container stacking', () => {
  it('splits from 56 rem of its container and stacks below it', () => {
    const { container } = render(
      <div className="@container">
        <SplitPane stackBelow="@4xl" primary={<p>steps</p>} secondary={<p>output</p>} />
      </div>,
    );
    expect(container.firstElementChild?.firstElementChild).toHaveClass('flex-col', '@4xl:flex-row');
    expect(screen.getByText('steps').parentElement).toHaveClass('@4xl:w-(--split-pane-primary-width)');
    expect(screen.getByRole('separator')).toHaveClass('hidden', '@4xl:block');
  });
});
