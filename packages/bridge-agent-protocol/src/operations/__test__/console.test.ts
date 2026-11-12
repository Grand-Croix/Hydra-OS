import { describe, expect, it } from 'vitest';

import { close, open } from '../console.js';
import { consoleCatalog, getOperation, operations, setupCatalog } from '../index.js';

const OPEN_OK = {
  session_id: '11111111-1111-1111-1111-111111111111',
  producer_token: 'single-use-token',
  profile: 'hydra-admin',
  operator_email: 'operator@example.com',
  cols: 80,
  rows: 24,
  idle_timeout_seconds: 900,
  max_lifetime_seconds: 14_400,
};

describe('console.* catalog placement', () => {
  it('registers open and close under the console namespace and resolves via getOperation', () => {
    expect(Object.keys(consoleCatalog).sort()).toEqual(['console.close', 'console.open']);
    expect(operations['console.open']).toBe(open);
    expect(operations['console.close']).toBe(close);
    expect(getOperation('console.open')).toBe(open);
    expect(getOperation('console.close')).toBe(close);
  });

  it('keeps console.* out of the setup catalog so bridge bootstrap registration stays exact', () => {
    expect(Object.keys(setupCatalog).some((k) => k.startsWith('console.'))).toBe(false);
  });
});

describe('console.open input', () => {
  it('accepts a well-formed input', () => {
    expect(open.input.safeParse(OPEN_OK).success).toBe(true);
  });

  it('offers only the unprivileged admin profile', () => {
    expect(open.input.safeParse({ ...OPEN_OK, profile: 'root' }).success).toBe(false);
    expect(open.input.safeParse({ ...OPEN_OK, profile: '' }).success).toBe(false);
  });

  it('rejects a missing or empty producer token', () => {
    const { producer_token: _omitted, ...withoutToken } = OPEN_OK;
    expect(open.input.safeParse(withoutToken).success).toBe(false);
    expect(open.input.safeParse({ ...OPEN_OK, producer_token: '' }).success).toBe(false);
  });

  it('rejects a non-uuid session id and a malformed operator email', () => {
    expect(open.input.safeParse({ ...OPEN_OK, session_id: 'not-a-uuid' }).success).toBe(false);
    expect(open.input.safeParse({ ...OPEN_OK, operator_email: 'not-an-email' }).success).toBe(false);
  });

  it('rejects zero, negative, fractional or oversized terminal dimensions', () => {
    for (const bad of [0, -1, 1.5, 0x1_0000]) {
      expect(open.input.safeParse({ ...OPEN_OK, cols: bad }).success, `cols=${bad}`).toBe(false);
      expect(open.input.safeParse({ ...OPEN_OK, rows: bad }).success, `rows=${bad}`).toBe(false);
    }
  });

  it('rejects non-positive timeouts', () => {
    expect(open.input.safeParse({ ...OPEN_OK, idle_timeout_seconds: 0 }).success).toBe(false);
    expect(open.input.safeParse({ ...OPEN_OK, max_lifetime_seconds: -5 }).success).toBe(false);
  });

  it('does not carry the retired device id / hub connect url fields', () => {
    const keys = Object.keys(open.input.shape);
    expect(keys).not.toContain('device_id');
    expect(keys).not.toContain('hub_connect_url');
  });
});

describe('console.open output', () => {
  it('accepts a started report', () => {
    const parsed = open.output.safeParse({ child_pid: 4242, started: true, started_at: '2026-01-01T00:00:00.000Z' });
    expect(parsed.success).toBe(true);
  });

  it('rejects started=false (failures surface as OperationError, never as a false flag)', () => {
    const parsed = open.output.safeParse({ child_pid: 4242, started: false, started_at: '2026-01-01T00:00:00.000Z' });
    expect(parsed.success).toBe(false);
  });
});

describe('console.close', () => {
  it('accepts a session id with a short machine-readable reason', () => {
    const parsed = close.input.safeParse({ session_id: OPEN_OK.session_id, reason: 'operator_close' });
    expect(parsed.success).toBe(true);
  });

  it('rejects a reason with whitespace, control bytes or shell metacharacters', () => {
    for (const reason of ['', 'has space', 'line\nbreak', 'x;rm -rf /', 'UPPER', 'a'.repeat(65)]) {
      expect(close.input.safeParse({ session_id: OPEN_OK.session_id, reason }).success, reason).toBe(false);
    }
  });

  it('reports stopped either way so a repeat close is idempotent, not an error', () => {
    expect(close.output.safeParse({ stopped: true }).success).toBe(true);
    expect(close.output.safeParse({ stopped: false }).success).toBe(true);
  });
});
