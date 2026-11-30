// Pins the real client's error codes for an unreachable database, so a Prisma or adapter upgrade that renames one fails here.
// No database needed: a refused port and a stubbed resolver drive the failures.
import dns from 'node:dns';
import { describe, expect, it, vi } from 'vitest';
import { createPrismaClient, DATABASE_UNREACHABLE_CODES, Prisma } from './index';

async function queryError(connectionString: string): Promise<Prisma.PrismaClientKnownRequestError> {
  const prisma = createPrismaClient({ connectionString });
  try {
    await prisma.account.findFirst();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) return error;
    throw error;
  } finally {
    await prisma.$disconnect();
  }
  throw new Error('expected the query to fail');
}

describe('DATABASE_UNREACHABLE_CODES', () => {
  it('classifies a refused connection (P1001) as unreachable', async () => {
    const error = await queryError('postgresql://user:pass@127.0.0.1:1/hydraos');
    expect(error.code).toBe('P1001');
    expect(DATABASE_UNREACHABLE_CODES).toContain(error.code);
  }, 30_000);

  it('classifies a resolver failure, which adapter-pg passes through unmapped, as unreachable', async () => {
    const lookup = vi.spyOn(dns, 'lookup').mockImplementation((...args) => {
      const callback = args.at(-1);
      if (typeof callback !== 'function') return;
      const error = Object.assign(new Error('getaddrinfo EAI_AGAIN db.example.test'), {
        code: 'EAI_AGAIN',
        errno: -3001,
        syscall: 'getaddrinfo',
        hostname: 'db.example.test',
      });
      process.nextTick(() => callback(error, '', 0));
    });
    let error: Prisma.PrismaClientKnownRequestError;
    try {
      error = await queryError('postgresql://user:pass@db.example.test:5432/hydraos');
      expect(lookup).toHaveBeenCalled();
    } finally {
      lookup.mockRestore();
    }
    expect(error.code).toBe('EAI_AGAIN');
    expect(DATABASE_UNREACHABLE_CODES).toContain(error.code);
  }, 30_000);
});
