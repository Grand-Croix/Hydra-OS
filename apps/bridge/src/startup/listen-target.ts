// docker-compose maps host 8080:8080 — changing this default breaks the container-to-host port mapping.
export const DEFAULT_PORT = 8080;

export const DEFAULT_HOST = '127.0.0.1';

export function resolveListenPort(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.PORT;
  if (raw === undefined) return DEFAULT_PORT;
  const trimmed = raw.trim();
  if (!/^[+-]?\d+(_\d+)*$/.test(trimmed)) {
    throw new Error(`Invalid PORT environment variable: ${JSON.stringify(raw)} (must be an integer)`);
  }
  return Number.parseInt(trimmed.replace(/_/g, ''), 10);
}

export function resolveListenHost(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.HOST;
  if (raw === undefined || raw.length === 0) return DEFAULT_HOST;
  return raw;
}

// nginx terminates TLS on the same host, so only a loopback peer may speak for a client.
export const DEFAULT_TRUSTED_PROXIES: readonly string[] = ['127.0.0.1', '::1'];

// H17: `trustProxy: true` told Fastify to believe X-Forwarded-For from ANY peer, so with HOST=0.0.0.0 a
// caller reaching the port directly could set req.ip to any address it liked — defeating every client-IP
// binding on the bridge (initrd ownership, chain token binding). Trust only the co-located proxy by default.
// BRIDGE_TRUST_PROXY overrides: a comma-separated IP/CIDR list, 'false' to disable, 'true' to restore the
// old trust-everything behaviour (only safe when nothing but a proxy can reach the port).
export function resolveTrustProxy(env: NodeJS.ProcessEnv = process.env): boolean | string[] {
  const raw = env.BRIDGE_TRUST_PROXY?.trim();
  if (raw === undefined || raw.length === 0) return [...DEFAULT_TRUSTED_PROXIES];
  if (raw === 'false' || raw === '0') return false;
  if (raw === 'true' || raw === '1') return true;
  const entries = raw
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
  return entries.length > 0 ? entries : [...DEFAULT_TRUSTED_PROXIES];
}
