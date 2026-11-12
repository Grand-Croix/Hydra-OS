import type { PrismaClient } from '@repo/database';

import { decryptSsoClientSecret, isEncryptedSsoClientSecret } from './sso-secret-crypto.ts';

function decryptSsoProviderRow(row: unknown, pepper: string): unknown {
  if (typeof row !== 'object' || row === null || !('oidcConfig' in row)) return row;
  const oidcConfig = row.oidcConfig;
  if (typeof oidcConfig !== 'string') return row;
  let parsed: unknown;
  try {
    parsed = JSON.parse(oidcConfig);
  } catch {
    return row;
  }
  if (typeof parsed !== 'object' || parsed === null || !('clientSecret' in parsed)) return row;
  const clientSecret = parsed.clientSecret;
  if (typeof clientSecret !== 'string' || !isEncryptedSsoClientSecret(clientSecret)) return row;
  return {
    ...row,
    oidcConfig: JSON.stringify({ ...parsed, clientSecret: decryptSsoClientSecret(pepper, clientSecret) }),
  };
}

/** Hands better-auth's adapter plaintext client secrets while the stored rows stay encrypted. */
export function withSsoClientSecretDecryption(prismaClient: PrismaClient, pepper: string) {
  return prismaClient.$extends({
    query: {
      ssoProvider: {
        async $allOperations({ args, query }) {
          const result = await query(args);
          if (Array.isArray(result)) return result.map((row) => decryptSsoProviderRow(row, pepper));
          return decryptSsoProviderRow(result, pepper);
        },
      },
    },
  });
}
