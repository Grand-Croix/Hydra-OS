import type { FastifyRequest } from 'fastify';
import { describe, expect, it } from 'vitest';

import { isDirectLocalCaller } from '../telegraf-writer.module';

function request(
  remoteAddress: string,
  headers: Record<string, string> = {},
): Pick<FastifyRequest, 'socket' | 'headers'> {
  return { socket: { remoteAddress }, headers } as unknown as Pick<FastifyRequest, 'socket' | 'headers'>;
}

// the secrets route hands telegraf plaintext snmp passphrases, so only a direct local caller gets them
describe('isDirectLocalCaller', () => {
  it.each(['127.0.0.1', '::1', '::ffff:127.0.0.1'])('accepts a direct caller on %s', (address) => {
    expect(isDirectLocalCaller(request(address))).toBe(true);
  });

  it.each([
    ['a remote socket', request('10.1.2.3')],
    ['a forwarded request', request('127.0.0.1', { 'x-forwarded-for': '10.1.2.3' })],
  ])('refuses %s', (_label, req) => {
    expect(isDirectLocalCaller(req)).toBe(false);
  });
});
