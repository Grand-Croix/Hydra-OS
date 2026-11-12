// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Stepper } from './stepper';

afterEach(cleanup);

describe('Stepper', () => {
  it('steps in both directions when nothing holds the value', () => {
    render(<Stepper label="Stack slot" tag="stack.slot" value={3} min={0} max={9} onChange={vi.fn()} />);

    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Decrease Stack slot' }).disabled).toBe(false);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Increase Stack slot' }).disabled).toBe(false);
  });

  it('names each button for the value it steps, in the tooltip too', () => {
    render(<Stepper label="Stack slot" tag="stack.slot" value={3} min={0} max={9} onChange={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Decrease Stack slot' }).title).toBe('Decrease Stack slot');
    expect(screen.getByRole('button', { name: 'Increase Stack slot' }).title).toBe('Increase Stack slot');
  });

  it('goes inert in both directions when a pin holds the path, and says which one', () => {
    render(
      <Stepper
        label="Stack slot"
        tag="stack.slot"
        value={3}
        min={0}
        max={9}
        locked="held by BROKKR_PIN_STACK_SLOT"
        onChange={vi.fn()}
      />,
    );

    for (const name of ['Decrease Stack slot', 'Increase Stack slot']) {
      const btn = screen.getByRole<HTMLButtonElement>('button', { name });
      expect(btn.disabled).toBe(true);
      expect(btn.title).toBe('held by BROKKR_PIN_STACK_SLOT');
    }
  });
});
