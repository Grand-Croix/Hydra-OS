import { DNS_LABEL_RE } from '@repo/api-client';

export interface StaffHost {
  /** scheme and host with no trailing slash: the CORS origin of the staff hostname */
  origin: string;
  /** lower case, with the port when it is not the default of the scheme */
  host: string;
  protocol: 'http' | 'https';
  /** the value of BASE_URL: the base URL of each other hostname */
  customerBaseUrl: string;
}

export type StaffHostEnv = Readonly<Record<string, string | undefined>>;

export class InvalidStaffBaseUrlError extends Error {
  constructor(rule: string) {
    super(`Invalid STAFF_BASE_URL: ${rule}`);
    this.name = 'InvalidStaffBaseUrlError';
  }
}

export const STAFF_HOST = Symbol('STAFF_HOST');

const PROTOCOLS = { 'http:': 'http', 'https:': 'https' } as const;
const DEFAULT_PORT = { http: ':80', https: ':443' } as const;

function isHttpProtocol(protocol: string): protocol is keyof typeof PROTOCOLS {
  return protocol in PROTOCOLS;
}

function parseHttpUrl(variable: string, value: string): { url: URL; protocol: StaffHost['protocol'] } {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (url === null || !isHttpProtocol(url.protocol)) {
    throw new InvalidStaffBaseUrlError(`${variable} must be an http or https URL when STAFF_BASE_URL is set.`);
  }
  return { url, protocol: PROTOCOLS[url.protocol] };
}

// the URL parser admits `*`, which Better Auth reads as a wildcard, and a trailing dot
// a bracket host is an IPv6 literal that the parser has checked
function isHostnameOrIpLiteral(hostname: string): boolean {
  return hostname.startsWith('[') || hostname.split('.').every((label) => DNS_LABEL_RE.test(label));
}

export function resolveStaffHost(env: StaffHostEnv): StaffHost | null {
  const raw = env.STAFF_BASE_URL?.trim();
  if (!raw) return null;

  const staff = parseHttpUrl('STAFF_BASE_URL', raw);
  if (staff.url.pathname !== '/' || staff.url.search || staff.url.hash || staff.url.username || staff.url.password) {
    throw new InvalidStaffBaseUrlError(
      'STAFF_BASE_URL must hold a scheme and a host only, with no path, query, fragment or credentials.',
    );
  }
  if (!isHostnameOrIpLiteral(staff.url.hostname)) {
    throw new InvalidStaffBaseUrlError(
      'STAFF_BASE_URL must name one DNS hostname or one IP literal, with no wildcard and no trailing dot.',
    );
  }

  const customerBaseUrl = env.BASE_URL?.trim();
  if (!customerBaseUrl) {
    throw new InvalidStaffBaseUrlError('STAFF_BASE_URL needs BASE_URL, the base URL of each other hostname.');
  }
  const customer = parseHttpUrl('BASE_URL', customerBaseUrl);
  // a cookie has no port, so the same hostname on another port shares one cookie jar
  if (customer.url.hostname === staff.url.hostname) {
    throw new InvalidStaffBaseUrlError(
      'STAFF_BASE_URL must name another hostname than BASE_URL. Another port is not enough.',
    );
  }

  const webBaseUrl = env.WEB_BASE_URL?.trim();
  if (webBaseUrl && parseHttpUrl('WEB_BASE_URL', webBaseUrl).url.hostname === staff.url.hostname) {
    throw new InvalidStaffBaseUrlError(
      'STAFF_BASE_URL must name another hostname than WEB_BASE_URL. Another port is not enough.',
    );
  }

  if (customer.protocol !== staff.protocol) {
    throw new InvalidStaffBaseUrlError('STAFF_BASE_URL must have the scheme of BASE_URL.');
  }

  return { origin: staff.url.origin, host: staff.url.host, protocol: staff.protocol, customerBaseUrl };
}

// an exact compare with no URL parser, so a user part, a path or a second host never matches
export function isStaffHostRequest(hostHeader: string | undefined, staffHost: StaffHost | null): boolean {
  if (staffHost === null || hostHeader === undefined) return false;
  const lower = hostHeader.trim().toLowerCase();
  const suffix = DEFAULT_PORT[staffHost.protocol];
  return (lower.endsWith(suffix) ? lower.slice(0, -suffix.length) : lower) === staffHost.host;
}
