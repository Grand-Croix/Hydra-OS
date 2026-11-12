// The sol-logs cursor is a Redis LIST offset; an unsafe integer reaches LRANGE as '1e+21' and Redis rejects it, so it must fail validation as a 400.
import { describe, expect, it } from 'vitest';
import { JobSolLogsQuerySchema } from '../job-logs';

describe('JobSolLogsQuerySchema.cursor upper bound', () => {
  it.each([
    ['exponent notation', '1e21'],
    ['int64 max', '9223372036854775807'],
    ['first unsafe integer', '9007199254740992'],
  ])('rejects %s', (_label, cursor) => {
    expect(JobSolLogsQuerySchema.safeParse({ cursor }).success).toBe(false);
  });

  it('accepts Number.MAX_SAFE_INTEGER', () => {
    expect(JobSolLogsQuerySchema.parse({ cursor: '9007199254740991' }).cursor).toBe(Number.MAX_SAFE_INTEGER);
  });
});
