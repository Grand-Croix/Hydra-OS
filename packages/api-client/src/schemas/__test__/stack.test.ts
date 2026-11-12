import { describe, expect, it } from 'vitest';
import { StackProvisioningEntrySchema, StackSubmitSchema, StackSummarySchema } from '../stack';

describe('StackSubmitSchema', () => {
  it.each([[{ yaml: 'kind: Stack' }], [{ image: 'oci://registry.example.com/demo:1' }], [{ spec: {} }]])(
    'accepts a body carrying exactly one source: %o',
    (body) => {
      expect(StackSubmitSchema.safeParse({ ...body, zoneId: 'zone-1' }).success).toBe(true);
    },
  );

  it('rejects a body with no source so the request fails at the contract, not deep in the service', () => {
    expect(StackSubmitSchema.safeParse({ zoneId: 'zone-1' }).success).toBe(false);
  });

  it('rejects a body with two sources because the hub could not tell which one to admit', () => {
    expect(StackSubmitSchema.safeParse({ yaml: 'kind: Stack', spec: {} }).success).toBe(false);
  });
});

describe('StackSummarySchema', () => {
  const summary = {
    id: 'stack-1',
    name: 'demo',
    phase: 'Fulfilled',
    paused: false,
    zoneId: null,
    image: null,
    reconcileIntervalSeconds: null,
    hostCount: 1,
    roleCount: 1,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: null,
  };

  it('accepts a summary with nullable fields unset', () => {
    expect(StackSummarySchema.safeParse(summary).success).toBe(true);
  });

  it('rejects a phase outside the persisted StackPhase enum', () => {
    expect(StackSummarySchema.safeParse({ ...summary, phase: 'Removing' }).success).toBe(false);
  });
});

describe('StackProvisioningEntrySchema', () => {
  it.each(['requested', 'ok', 'failed'])('accepts the %s status the hub reports', (status) => {
    const entry = {
      hostId: 'server-1',
      serverId: null,
      status,
      error: null,
      requestedAt: '2026-10-01T00:00:00.000Z',
      updatedAt: null,
    };
    expect(StackProvisioningEntrySchema.safeParse(entry).success).toBe(true);
  });

  it('rejects a status outside requested/ok/failed', () => {
    const entry = {
      hostId: 'server-1',
      serverId: 'server-1',
      status: 'pending',
      error: null,
      requestedAt: '2026-10-01T00:00:00.000Z',
      updatedAt: null,
    };
    expect(StackProvisioningEntrySchema.safeParse(entry).success).toBe(false);
  });
});
