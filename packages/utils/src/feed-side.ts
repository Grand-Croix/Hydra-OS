export type FeedSide = 'A' | 'B';

/** Shared with the feed side SQL in @repo/database; each adds its own word boundaries. */
export const FEED_SIDE_PATTERN = String.raw`feed\s*([ab])`;

const FEED_SIDE_REGEX = new RegExp(String.raw`\b${FEED_SIDE_PATTERN}\b`, 'i');

/** Redundancy feed named in a power port or outlet label, e.g. "Feed A (red)"; NetBox has no field for it. */
export function feedSideFromText(text: string | null | undefined): FeedSide | null {
  const side = text?.match(FEED_SIDE_REGEX)?.[1]?.toUpperCase();
  return side === 'A' || side === 'B' ? side : null;
}
