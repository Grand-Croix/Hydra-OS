import { describe, expect, it } from 'vitest';
import { feedSideFromText } from '../feed-side';

describe('feedSideFromText', () => {
  it('reads the feed letter from a label with or without the colour', () => {
    expect(feedSideFromText('Feed A')).toBe('A');
    expect(feedSideFromText('Power Inlet (Feed B)')).toBe('B');
    expect(feedSideFromText('feed a (red)')).toBe('A');
    expect(feedSideFromText('FEED B (blue)')).toBe('B');
  });

  it('returns null when no feed side is named', () => {
    expect(feedSideFromText(null)).toBeNull();
    expect(feedSideFromText('')).toBeNull();
    expect(feedSideFromText('Feed C')).toBeNull();
    expect(feedSideFromText('Feedback loop')).toBeNull();
    expect(feedSideFromText('Feed Bank1')).toBeNull();
  });
});
