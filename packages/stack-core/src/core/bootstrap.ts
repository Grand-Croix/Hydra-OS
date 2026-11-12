// Dev bootstrap minting: a host's auth.json with the root CA anchor and a single-use JWT signed
// RS256 by the CA key. The server verifies the JWT with the CA cert; the agent only presents it.

import { createPublicKey, createSign, createVerify, randomUUID } from 'crypto';

/** The auth.json shape the agent expects. */
export interface BootstrapBundle {
  /** Agent-facing gRPC endpoint the agent dials for Enrollment.CheckIn. */
  server: string;
  /** The collapsed stack this host is scoped to. */
  stack: string;
  /** This host's identity within the stack. */
  rentalId: string;
  /** The host's stack role (informational). */
  role?: string;
  /** CA trust anchor (root cert PEM) — verifies the server offline on first contact. */
  caTrustAnchorPEM: string;
  /** Single-use, scoped bearer presented at enrollment. */
  jwt: string;
  /**
   * Peer-mesh seed addresses (`ip:port`) authored at provision time.
   * The node dials these to join the mesh; omitted/empty for the first node, which
   * forms a solo mesh. These come from the fleet, not server runtime state.
   */
  seeds?: string[];
  /** This host's advertised mesh host (its routable IP). Empty → the agent self-derives it. */
  meshAdvertise?: string;
}

export interface MintBootstrapOptions {
  server: string;
  stack: string;
  rentalId: string;
  role?: string;
  caTrustAnchorPEM: string;
  /** The CA's root private key (PEM) — signs the JWT (RS256). */
  signingKeyPem: string;
  /** Token lifetime in seconds (default 3600). */
  ttlSeconds?: number;
  /** Issued-at epoch seconds (injectable for determinism; defaults to now). */
  now?: number;
  /** Peer-mesh seed addresses (`ip:port`) for the bundle. */
  seeds?: string[];
  /** This host's advertised mesh host (its routable IP). */
  meshAdvertise?: string;
}

/** Mint a dev bootstrap bundle for one host (JWT signed by the CA key, RS256). */
export function mintDevBootstrap(opts: MintBootstrapOptions): BootstrapBundle {
  const iat = opts.now ?? Math.floor(Date.now() / 1000);
  const jwt = signRs256(
    {
      iss: 'brokkr-stacks',
      sub: opts.rentalId,
      stack: opts.stack,
      role: opts.role,
      jti: randomUUID(),
      iat,
      exp: iat + (opts.ttlSeconds ?? 3600),
    },
    opts.signingKeyPem,
  );
  return {
    server: opts.server,
    stack: opts.stack,
    rentalId: opts.rentalId,
    role: opts.role,
    caTrustAnchorPEM: opts.caTrustAnchorPEM,
    jwt,
    ...(opts.meshAdvertise ? { meshAdvertise: opts.meshAdvertise } : {}),
    ...(opts.seeds && opts.seeds.length ? { seeds: opts.seeds } : {}),
  };
}

export interface BootstrapClaims {
  iss: string;
  sub: string; // rentalId
  stack: string;
  role?: string;
  jti: string;
  iat: number;
  exp: number;
}

/**
 * Verify a dev bootstrap JWT (RS256, signed by the CA) and return its claims.
 * `caCertPem` is the root CA cert (its public key verifies the signature). Throws
 * on a bad algorithm, signature, expiry, or missing/blank authoritative claims.
 * This is the server side of enrollment — the JWT is authoritative for the host's
 * stack + identity, so every field it asserts is validated before use.
 */
export function verifyDevJwt(token: string, caCertPem: string, now?: number): BootstrapClaims {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('malformed JWT');
  const [header, body, sig] = parts;

  // Pin the algorithm to RS256: never let the token's own header select the
  // verification scheme (the classic "alg" confusion / alg:none downgrade).
  let alg: unknown;
  try {
    ({ alg } = JSON.parse(Buffer.from(header, 'base64url').toString('utf8')) as { alg?: unknown });
  } catch {
    throw new Error('malformed JWT header');
  }
  if (alg !== 'RS256') throw new Error(`unsupported JWT alg: ${String(alg)}`);

  let ok = false;
  try {
    const pub = createPublicKey(caCertPem); // extract the public key from the CA cert
    ok = createVerify('RSA-SHA256').update(`${header}.${body}`).verify(pub, Buffer.from(sig, 'base64url'));
  } catch {
    throw new Error('bad JWT signature');
  }
  if (!ok) throw new Error('bad JWT signature');

  const claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as BootstrapClaims;
  // Authoritative claims must be present and well-formed — a token that omits
  // them must be rejected, not silently treated as unscoped or non-expiring.
  if (claims.iss !== 'brokkr-stacks') throw new Error('unexpected JWT issuer');
  if (typeof claims.stack !== 'string' || !claims.stack) throw new Error('JWT missing stack');
  if (typeof claims.sub !== 'string' || !claims.sub) throw new Error('JWT missing sub (rentalId)');
  if (typeof claims.jti !== 'string' || !claims.jti) throw new Error('JWT missing jti');
  if (typeof claims.exp !== 'number') throw new Error('JWT missing exp');
  const t = now ?? Math.floor(Date.now() / 1000);
  if (claims.exp < t) throw new Error('JWT expired');
  return claims;
}

/**
 * Single-use enforcement for bootstrap JWTs (M1). A bootstrap token carries a
 * unique `jti` and is meant to be spent on first enrollment; without tracking,
 * a captured token is replayable until `exp`. ReplayGuard records consumed jtis
 * (until their own expiry, then prunes) so a replay is rejected. In-memory by
 * design — bootstrap tokens are short-lived, so a restart's amnesia only widens
 * the replay window back to `exp`, never past it. Both the gRPC and HTTP
 * enrollment paths share one guard so a jti can't be spent once on each.
 */
export class ReplayGuard {
  private readonly seen = new Map<string, number>(); // jti -> exp (epoch seconds)

  /** Throw if this jti was already consumed; otherwise record it until exp. */
  consume(jti: string, exp: number, now?: number): void {
    const t = now ?? Math.floor(Date.now() / 1000);
    this.prune(t);
    if (this.seen.has(jti)) throw new Error('JWT already used (replay rejected)');
    this.seen.set(jti, exp);
  }

  private prune(t: number): void {
    for (const [jti, exp] of this.seen) if (exp < t) this.seen.delete(jti);
  }
}

/**
 * Verify a bootstrap JWT AND spend its jti in one step — the only entry point
 * enrollment should use, so signature/claim validation and replay rejection are
 * never accidentally decoupled.
 */
export function verifyAndConsumeDevJwt(
  token: string,
  caCertPem: string,
  guard: ReplayGuard,
  now?: number,
): BootstrapClaims {
  const claims = verifyDevJwt(token, caCertPem, now);
  guard.consume(claims.jti, claims.exp, now);
  return claims;
}

function signRs256(payload: Record<string, unknown>, privateKeyPem: string): string {
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  const data = `${header}.${body}`;
  const sig = createSign('RSA-SHA256').update(data).sign(privateKeyPem).toString('base64url');
  return `${data}.${sig}`;
}

function b64url(s: string): string {
  return Buffer.from(s, 'utf8').toString('base64url');
}
