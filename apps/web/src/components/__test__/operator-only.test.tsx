import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OperatorOnly } from '../operator-only';

const { useIsInstanceOperator } = vi.hoisted(() => ({ useIsInstanceOperator: vi.fn() }));

vi.mock('~/hooks/use-is-instance-operator', () => ({ useIsInstanceOperator }));

function renderGate() {
  return render(
    <OperatorOnly fallback={<span>fallback</span>}>
      <span>operator content</span>
    </OperatorOnly>,
  );
}

describe('OperatorOnly', () => {
  beforeEach(() => {
    useIsInstanceOperator.mockReset();
  });

  it('renders its children for the instance operator', () => {
    useIsInstanceOperator.mockReturnValue({ isInstanceOperator: true, isPending: false });
    renderGate();
    expect(screen.getByText('operator content')).toBeInTheDocument();
    expect(screen.queryByText('fallback')).not.toBeInTheDocument();
  });

  it('renders the fallback once the capability resolves to a non-operator', () => {
    useIsInstanceOperator.mockReturnValue({ isInstanceOperator: false, isPending: false });
    renderGate();
    expect(screen.getByText('fallback')).toBeInTheDocument();
    expect(screen.queryByText('operator content')).not.toBeInTheDocument();
  });

  it('renders nothing while the capability loads', () => {
    useIsInstanceOperator.mockReturnValue({ isInstanceOperator: false, isPending: true });
    const { container } = renderGate();
    expect(container).toBeEmptyDOMElement();
  });
});
