import { describe, expect, it } from 'vitest';
import { formatCommitRate } from '../circuit-badges';

describe('formatCommitRate', () => {
  it('shows whole gigabits when the rate divides evenly', () => {
    expect(formatCommitRate(100_000_000)).toBe('100 Gbps');
    expect(formatCommitRate(1_000_000)).toBe('1 Gbps');
  });

  it('shows whole megabits below a gigabit or when gigabits do not divide evenly', () => {
    expect(formatCommitRate(10_000)).toBe('10 Mbps');
    expect(formatCommitRate(2_500_000)).toBe('2500 Mbps');
  });

  it('falls back to kilobits', () => {
    expect(formatCommitRate(1_500)).toBe('1500 Kbps');
    expect(formatCommitRate(64)).toBe('64 Kbps');
  });
});
