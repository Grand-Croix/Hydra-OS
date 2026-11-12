import { Resolver } from 'node:dns/promises';

export const SSO_DOMAIN_TXT_RESOLVER = 'SSO_DOMAIN_TXT_RESOLVER';

const LOOKUP_TIMEOUT_MS = 3_000;
const OVERALL_TIMEOUT_MS = 5_000;

/** The only outbound call domain verification makes: a TXT lookup, one string array per record. */
export interface SsoDomainTxtResolver {
  resolveTxt(name: string): Promise<string[][]>;
}

export class SsoDomainTxtLookupError extends Error {
  constructor(
    readonly kind: 'not-found' | 'unavailable',
    message: string,
  ) {
    super(message);
  }
}

const NOT_FOUND_CODES = new Set(['ENODATA', 'ENOTFOUND']);

const errorCode = (error: unknown): string | undefined =>
  typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
    ? error.code
    : undefined;

/** c-ares follows CNAME chains inside DNS answers only; nothing here opens a connection to a resolved target. */
export class DnsSsoDomainTxtResolver implements SsoDomainTxtResolver {
  async resolveTxt(name: string): Promise<string[][]> {
    const resolver = new Resolver({ timeout: LOOKUP_TIMEOUT_MS, tries: 1 });
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        resolver.cancel();
        reject(new SsoDomainTxtLookupError('unavailable', 'The DNS lookup timed out'));
      }, OVERALL_TIMEOUT_MS);
    });
    try {
      return await Promise.race([resolver.resolveTxt(name), deadline]);
    } catch (error) {
      if (error instanceof SsoDomainTxtLookupError) throw error;
      const code = errorCode(error);
      if (code && NOT_FOUND_CODES.has(code)) {
        throw new SsoDomainTxtLookupError('not-found', `No TXT record exists at ${name}`);
      }
      throw new SsoDomainTxtLookupError('unavailable', `The DNS lookup failed${code ? ` (${code})` : ''}`);
    } finally {
      clearTimeout(timer);
    }
  }
}
