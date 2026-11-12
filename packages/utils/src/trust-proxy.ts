// TRUST_PROXY must only be set behind an edge proxy with the real hop count — trusting forwarded IP headers on an exposed deployment lets clients spoof per-IP rate limits.
import proxyaddr from 'proxy-addr';
import { getErrorMessage } from './error';

export type TrustProxyEnv = Readonly<Record<string, string | undefined>>;

export interface TrustProxyConfig {
  setting: boolean | number | string;
}

export class InvalidTrustProxyError extends Error {
  constructor(raw: string, cause?: unknown) {
    super(
      `Invalid TRUST_PROXY value ${JSON.stringify(raw)}: expected "true"/"false", a non-negative ` +
        `integer hop count, or a comma-separated list of IP/CIDR addresses or presets ` +
        `(loopback, linklocal, uniquelocal).${cause === undefined ? '' : ` ${getErrorMessage(cause)}`}`,
      { cause },
    );
    this.name = 'InvalidTrustProxyError';
  }
}

const HOP_COUNT = /^\d+$/;
const PRESETS = new Set(['loopback', 'linklocal', 'uniquelocal']);
const IPV4_DOTTED = /^\d{1,3}(\.\d{1,3}){3}(\/(\d{1,2}|\d{1,3}(\.\d{1,3}){3}))?$/;

// proxy-addr also accepts inet_aton forms such as '0x2', so restrict entries to unambiguous syntax.
function isAddressEntry(entry: string): boolean {
  return PRESETS.has(entry) || IPV4_DOTTED.test(entry) || entry.includes(':');
}

function isDisabled(raw: string | undefined): boolean {
  return !raw || raw === 'false' || (HOP_COUNT.test(raw) && Number(raw) === 0);
}

// Express treats boolean `true` as "trust every hop" (client-forgeable req.ip), so only the literal
// 'true' maps to it. A numeric string is always a hop count: '1' is one trusted hop, never `true`.
export function resolveTrustProxyConfig(env: TrustProxyEnv): TrustProxyConfig {
  const raw = env.TRUST_PROXY?.trim();
  if (isDisabled(raw)) return { setting: false };
  const value = raw as string;
  if (value === 'true') return { setting: true };
  if (HOP_COUNT.test(value)) {
    const hops = Number(value);
    if (!Number.isSafeInteger(hops)) throw new InvalidTrustProxyError(value);
    return { setting: hops };
  }
  const entries = value.split(',').map((v) => v.trim());
  if (!entries.every(isAddressEntry)) throw new InvalidTrustProxyError(value);
  try {
    proxyaddr.compile(entries);
  } catch (cause) {
    throw new InvalidTrustProxyError(value, cause);
  }
  return { setting: value };
}

export function trustProxyBootWarning(env: TrustProxyEnv): string | null {
  if (env.NODE_ENV !== 'production') return null;
  const raw = env.TRUST_PROXY?.trim();
  if (isDisabled(raw)) {
    return (
      'TRUST_PROXY is unset in production: req.ip falls back to the proxy peer address, so per-IP auth ' +
      'rate limits collapse into one shared bucket behind the edge proxy. ' +
      'Set TRUST_PROXY to the exact trusted-proxy hop count — see apps/api/README.md.'
    );
  }
  if (raw === 'true') {
    return (
      "TRUST_PROXY is 'true' in production: Express then trusts the left-most X-Forwarded-For entry " +
      'from any client, so req.ip is client-forgeable and per-IP auth rate limits can be evaded. ' +
      'Set TRUST_PROXY to the exact trusted-proxy hop count instead — see apps/api/README.md.'
    );
  }
  return null;
}
