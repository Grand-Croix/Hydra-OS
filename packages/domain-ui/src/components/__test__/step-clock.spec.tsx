import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeadlineCountdown, formatLiveMs, useNow } from '../step-clock';

function Reader({ label }: { label: string }) {
  const now = useNow(true);
  return <span data-testid={label}>{now}</span>;
}

function Remaining({ deadlineAtMs }: { deadlineAtMs: number }) {
  const now = useNow(true);
  return <span data-testid="remaining">{formatLiveMs(deadlineAtMs - now)} left</span>;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('useNow', () => {
  it('moves every reader on the same wall-clock second whenever it mounted', () => {
    vi.useFakeTimers({ now: 10_400 });
    const { rerender } = render(<Reader label="first" />);
    act(() => vi.advanceTimersByTime(300));
    rerender(
      <>
        <Reader label="first" />
        <Reader label="second" />
      </>,
    );
    for (const at of [11_000, 11_500, 12_000, 13_000]) {
      act(() => vi.advanceTimersByTime(at - Date.now()));
      expect(screen.getByTestId('second').textContent).toBe(screen.getByTestId('first').textContent);
    }
    expect(screen.getByTestId('first')).toHaveTextContent('13000');
  });
});

describe('DeadlineCountdown', () => {
  it('counts down on the same tick as the step clock beside it', () => {
    vi.useFakeTimers({ now: 20_250 });
    const deadline = 20_250 + 30 * 60_000;
    const { rerender } = render(<Remaining deadlineAtMs={deadline} />);
    act(() => vi.advanceTimersByTime(600));
    rerender(
      <>
        <Remaining deadlineAtMs={deadline} />
        <DeadlineCountdown deadlineAtMs={deadline} />
      </>,
    );
    for (let tick = 0; tick < 4; tick += 1) {
      act(() => vi.advanceTimersByTime(500));
      expect(screen.getByText(/left$/, { selector: 'time' }).textContent).toBe(
        screen.getByTestId('remaining').textContent,
      );
    }
  });
});

describe('formatLiveMs', () => {
  it('counts a live time in whole seconds', () => {
    expect(formatLiveMs(12_345)).toBe('12s');
    expect(formatLiveMs(72_900)).toBe('1m 12s');
    expect(formatLiveMs(-500)).toBe('0s');
  });
});
