export const FEED_SIDES = ['A', 'B'] as const;
export type FeedSide = (typeof FEED_SIDES)[number];

export function isFeedSide(value: string): value is FeedSide {
  return (FEED_SIDES as readonly string[]).includes(value);
}

/** Shared with the feed side SQL in @repo/database; each adds its own word boundaries. */
export const FEED_SIDE_PATTERN = String.raw`feed\s*([ab])`;

const FEED_SIDE_REGEX = new RegExp(String.raw`\b${FEED_SIDE_PATTERN}\b`, 'i');

/** Redundancy feed named in a power port or outlet label, e.g. "Feed A (red)"; NetBox has no field for it. */
export function feedSideFromText(text: string | null | undefined): FeedSide | null {
  const side = text?.match(FEED_SIDE_REGEX)?.[1]?.toUpperCase();
  return side !== undefined && isFeedSide(side) ? side : null;
}
