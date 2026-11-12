// Identity port — the CA hierarchy behind JWT → mTLS agent identity.
//
//   Server root CA ──┬── sub-CA · collapsed stack A ── per-machine certs
//                    └── sub-CA · collapsed stack B ── per-machine certs
//
// The server runs the root CA and mints a dedicated sub-CA per collapsed
// stack; per-machine agent certs are issued from the *stack's*
// sub-CA, never the root directly. This makes the stack a hard isolation
// boundary (revoke one sub-CA → tear down trust for that stack alone).
//
// The CertAuthority owns key material and signing; it persists the root + each
// sub-CA through the PersistenceStore so the hierarchy survives a restart. The
// concrete X.509 implementation lives outside core;
// core holds only this interface so the signer can be swapped (e.g. for an
// HSM/KMS-backed one) without touching the engine.

import type { SubCaRecord } from './persistence.js';

/** A signed per-machine certificate plus the chain back to the root. */
export interface IssuedCert {
  /** PEM of the leaf cert; subject is the host identity (rentalId). */
  certPem: string;
  /** [sub-CA cert, root cert] — what the agent presents on mTLS. */
  chainPem: string[];
}

/** A TLS serving keypair for the stack server's own endpoint. */
export interface ServerCert {
  certPem: string;
  keyPem: string;
}

export interface CertAuthority {
  /** Load (or create + persist) the root CA. Called once at startup. */
  init(): Promise<void>;

  /** PEM of the root CA cert — the trust anchor a bootstrap JWT vouches for, and
   *  the public key the bootstrap JWT signature is verified against. */
  rootCertPem(): string;

  /** PEM of the root CA private key — signs the bootstrap JWT (RS256). Server-only;
   *  never leaves the process. */
  rootPrivateKeyPem(): string;

  /**
   * Mint a TLS serving certificate for the stack server's own endpoint,
   * signed by the root CA, with the given hostnames/IPs as SANs. Because it
   * chains to the root, any client holding the root anchor (every enrolled
   * agent — it is the bootstrap CA trust anchor) can verify the server. This is
   * what lets the dev API run over HTTPS the agent can actually trust.
   */
  serverCert(hosts: string[]): ServerCert;

  /**
   * Get the stack's sub-CA, creating + persisting it on first call. This
   * is what `submit` calls when admitting a Stack, and what `init` relies
   * on having reloaded for already-admitted ones.
   */
  getOrCreateSubCa(stack: string): Promise<SubCaRecord>;

  /**
   * Sign an agent's PKCS#10 CSR with the stack's sub-CA, returning the
   * per-machine cert + chain. This is the server side of Enrollment.CheckIn
   * (schemas/stack.proto): the agent's private key never leaves the host;
   * only the CSR crosses, and only the signed cert comes back.
   */
  signCsr(stack: string, csrPem: string, subjectId: string): Promise<IssuedCert>;

  /**
   * Verify a presented leaf chains to the stack's sub-CA (and root) and is
   * currently valid. The explicit trust check behind mTLS: identity is only
   * trusted once the cert is proven CA-issued, never inferred from an unverified
   * cert's fields. Synchronous (no I/O — the sub-CA is already cached).
   */
  verifyAgentCert(stack: string, leafPem: string): boolean;

  /** Drop a stack's sub-CA (on teardown) — scoped revocation. */
  removeSubCa(stack: string): Promise<void>;
}
