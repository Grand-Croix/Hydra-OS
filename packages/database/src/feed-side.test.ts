import { FEED_SIDE_PATTERN } from '@repo/utils';
import { describe, expect, it } from 'vitest';
import { outletFeedSideSql, powerPortFeedSideSql } from './index';

describe('feed side SQL', () => {
  it('reads the columns of the given table alias', () => {
    expect(outletFeedSideSql('o').sql).toContain('o."description"');
    expect(outletFeedSideSql('o').sql).toContain('o."powerPortId"');
    expect(powerPortFeedSideSql('p').sql).toContain('p."id"');
  });

  it('matches labels with the feedSideFromText pattern', () => {
    expect(outletFeedSideSql('o').sql).toContain(String.raw`from '\m${FEED_SIDE_PATTERN}\M'`);
  });
});
