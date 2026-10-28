import { Prisma } from '@repo/database';
import { describe, expect, it } from 'vitest';
import { outletFeedSide, outletFeedSideIs, powerPortFeedSideIs } from '../power-feed';

const inlet = (description: string | null) => ({ id: 'inlet-1', name: 'Power Inlet', description });

function sqlText(sql: Prisma.Sql): string {
  return sql.text.replace(/\s+/g, ' ').trim();
}

describe('outletFeedSide', () => {
  it('prefers the outlet label over the inlet', () => {
    expect(outletFeedSide('Feed B', inlet('Power Inlet (Feed A)'))).toBe('B');
  });

  it('inherits the feed of the inlet that feeds it', () => {
    expect(outletFeedSide(null, inlet('Power Inlet (Feed A)'))).toBe('A');
  });

  it('has no feed when the outlet has no inlet and names none', () => {
    expect(outletFeedSide('', null)).toBeNull();
  });
});

describe('feed side filters', () => {
  it('matches an outlet on its own label or the inlet that feeds it', () => {
    const sql = outletFeedSideIs('A');
    expect(sqlText(sql)).toContain(`upper(substring(lower(p."description") from '\\mfeed\\s*([ab])\\M'))`);
    expect(sqlText(sql)).toContain(`FROM "PowerPort" inlet WHERE inlet."id" = p."powerPortId")`);
    expect(sql.values).toEqual(['A']);
  });

  it('matches a power port on its own label or the outlet across its cable on a device of the same supplier', () => {
    const sql = powerPortFeedSideIs('B');
    const text = sqlText(sql);
    expect(text).toContain(`upper(substring(lower(p."description") from '\\mfeed\\s*([ab])\\M'))`);
    expect(text).toContain('JOIN "PowerOutlet" o ON o."id" = far."terminationId"');
    expect(text).toContain('od."supplierId" = d."supplierId"');
    expect(text).toContain('inlet."id" = o."powerPortId"');
    expect(text).toContain(
      `ct."terminationType" = 'POWER_PORT'::"CableTerminationType" AND ct."terminationId" = p."id"`,
    );
    expect(sql.values).toEqual(['B']);
  });
});
