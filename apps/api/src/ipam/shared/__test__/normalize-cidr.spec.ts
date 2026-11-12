// Checked by tsc: a refused `::cidr` cast would abort the caller's transaction, so normalizeCidr takes no tx client.
import type { Prisma } from '@repo/database';
import { describe, expect, it } from 'vitest';
import { normalizeCidr } from '../normalize-cidr';

function passTransactionClient(tx: Prisma.TransactionClient) {
  // @ts-expect-error a transaction client must not reach normalizeCidr
  return normalizeCidr(tx, '10.0.0.1/24');
}

describe('normalizeCidr', () => {
  it('takes no transaction client', () => {
    expect(passTransactionClient).toBeTypeOf('function');
  });
});
