import { outletFeedSideSql, powerPortFeedSideSql, Prisma } from '@repo/database';
import { feedSideFromText, type FeedSide } from '@repo/utils';
import { deviceRoleSummarySelect } from 'src/common/summary-select';
import { z } from 'zod';

export const outletInclude = {
  device: { select: deviceRoleSummarySelect },
  powerPort: { select: { id: true, name: true, description: true } },
} as const;

export const OutletInletRowSchema = z.object({ id: z.string(), name: z.string(), description: z.string().nullable() });
type OutletInletRow = z.infer<typeof OutletInletRowSchema>;

export function outletFeedSide(description: string | null, inlet: OutletInletRow | null | undefined): FeedSide | null {
  return feedSideFromText(description) ?? feedSideFromText(inlet?.description);
}

export function outletFeedSideIs(side: FeedSide): Prisma.Sql {
  return Prisma.sql`${outletFeedSideSql('p')} = ${side}`;
}

/** `p` is a PowerPort on device `d`; the far-end outlet must sit on a device of the same supplier. */
export const powerPortFeedSide = powerPortFeedSideSql(
  'p',
  Prisma.sql` JOIN "Device" od ON od."id" = o."deviceId" AND od."supplierId" = d."supplierId"`,
);

export function powerPortFeedSideIs(side: FeedSide): Prisma.Sql {
  return Prisma.sql`${powerPortFeedSide} = ${side}`;
}
