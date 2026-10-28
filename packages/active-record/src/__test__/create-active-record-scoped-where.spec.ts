import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ActiveRecordRegistry } from '../active-record.registry';
import { TenantContextRequiredError } from '../active-record.types';
import { createActiveRecord } from '../create-active-record';

const ServerSchema = z.object({
  id: z.string(),
  role: z.string(),
  organizationId: z.string(),
  deletedAt: z.date().nullable(),
});

class ServerRecord extends createActiveRecord(ServerSchema, 'device', {
  tenantField: 'organizationId',
  discriminator: { role: 'Server' },
  softDeleteField: 'deletedAt',
}) {}

class PlainRecord extends createActiveRecord(z.object({ id: z.string() }), 'circuitType') {}

beforeEach(() => {
  ActiveRecordRegistry.configureForTest({}, () => ({ organizationId: 'org-1', permissions: new Set<string>() }));
});

describe('scopedWhere', () => {
  it('returns the same pins _delegate() injects into reads', () => {
    expect(ServerRecord.scopedWhere()).toEqual({ organizationId: 'org-1', role: 'Server', deletedAt: null });
  });

  it('is empty for a record without a policy', () => {
    expect(PlainRecord.scopedWhere()).toEqual({});
  });

  it('fails closed without a request context', () => {
    ActiveRecordRegistry.configureForTest({}, null);
    expect(() => ServerRecord.scopedWhere()).toThrow(TenantContextRequiredError);
  });
});
