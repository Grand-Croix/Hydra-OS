import { describe, expect, it } from 'vitest';
import { postgresError } from '../postgres-error';

describe('postgresError', () => {
  it('reads the SQLSTATE and message the PrismaPg adapter nests under driverAdapterError', () => {
    const meta = {
      driverAdapterError: {
        name: 'DriverAdapterError',
        cause: {
          originalCode: '23505',
          originalMessage: 'duplicate key value violates unique constraint "Prefix_zone_dhcpRelayAgentIp_enabled_key"',
          kind: 'UniqueConstraintViolation',
        },
      },
    };

    expect(postgresError(meta)).toEqual({
      code: '23505',
      message: 'duplicate key value violates unique constraint "Prefix_zone_dhcpRelayAgentIp_enabled_key"',
    });
  });

  it('reads an adapter cause without a message', () => {
    expect(postgresError({ driverAdapterError: { cause: { originalCode: '23514' } } })).toEqual({
      code: '23514',
      message: '',
    });
  });

  it('falls back to the pre-adapter top-level code and message', () => {
    expect(postgresError({ code: '23514', message: 'violates check constraint "x"' })).toEqual({
      code: '23514',
      message: 'violates check constraint "x"',
    });
  });

  it('returns null for meta with no SQLSTATE', () => {
    expect(postgresError(undefined)).toBeNull();
    expect(postgresError({ modelName: 'Prefix' })).toBeNull();
  });
});
