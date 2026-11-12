import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MatrixReveal } from '../matrix-reveal';

const line = 'PAGE NOT FOUND '.repeat(4);

describe('MatrixReveal', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('reveals the lines and reports completion', async () => {
    const onComplete = vi.fn();
    render(<MatrixReveal lines={[line]} onComplete={onComplete} />);

    await act(() => vi.runAllTimersAsync());

    expect(screen.getByText(line.trim())).toBeInTheDocument();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('stops revealing once it unmounts mid-reveal', async () => {
    const onComplete = vi.fn();
    const consoleError = vi.spyOn(console, 'error');
    const { unmount } = render(<MatrixReveal lines={[line]} onComplete={onComplete} />);
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(screen.queryByText(line.trim())).toBeNull();

    unmount();
    await vi.runAllTimersAsync();

    expect(onComplete).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });
});
