import { z } from 'zod';

import { ZoneAclLedgerStateSchema } from '../schemas';

export const LedgerRowSchema = z.object({
  zoneId: z.string().describe('Zone UUID this ACL entry belongs to; the ledger primary key.'),
  userId: z.string().nullable().describe('RedisCloud ACL user id, or null while pending or once torn down.'),
  roleId: z.string().nullable().describe('RedisCloud ACL role id, or null once torn down.'),
  ruleId: z.string().nullable().describe('RedisCloud ACL rule id, or null once torn down.'),
  wrappedPassword: z.string().nullable().describe('Envelope-wrapped ACL password, or null once torn down.'),
  wrappedEncKey: z.string().nullable().describe('Envelope-wrapped zone encryption key, or null once torn down.'),
  state: ZoneAclLedgerStateSchema,
  updatedAt: z.date().describe('When the ledger row last changed.'),
});

export const LedgerRowsSchema = z.array(LedgerRowSchema);

export type LedgerRow = z.infer<typeof LedgerRowSchema>;
export type LedgerRows = z.infer<typeof LedgerRowsSchema>;
