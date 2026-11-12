// Persistence port — what the server must survive a restart with.
//
// The server keeps NO durable copy of routed
// *secrets* (join tokens, kubeconfigs, …): those live on the nodes and are
// re-fetched via FetchOutput. But two things genuinely must persist, or a
// restart loses the cluster:
//
//   1. Desired Stack state — the spec the server reconciles toward. Lose
//      it and the server forgets what it was building.
//   2. The CA hierarchy — the root CA and the per-collapsed-stack sub-CA.
//      "The cert IS the lookup": every enrolled agent holds a cert
//      chaining to its stack's sub-CA. If the server loses that sub-CA's
//      private key on restart, it can no longer validate those agents or issue
//      new per-machine certs — the whole fleet for that stack is orphaned.
//
// This is the durable seam. Routed runtime-born values are deliberately NOT
// here — they stay transient (StackState.outputs) by design.

import type { Stack } from './schema.js';

/** The root CA key material. Exactly one row exists for a server instance. */
export interface RootCaRecord {
  certPem: string;
  privateKeyPem: string;
  createdAt: number;
}

/** A per-collapsed-stack sub-CA. One per Stack; the isolation boundary. */
export interface SubCaRecord {
  stack: string;
  certPem: string;
  privateKeyPem: string;
  createdAt: number;
}

/**
 * Durable store for desired state + identity material. Async so a single
 * interface fits both a synchronous embedded DB (node:sqlite, standalone) and
 * an async Postgres client (the host's Prisma, plugin mode).
 */
export interface PersistenceStore {
  /** Create tables / run migrations as needed. Called once before use. */
  init(): Promise<void>;

  loadStacks(): Promise<Stack[]>;
  /** Upsert keyed by `doc.metadata.uid` (the canonical identity). */
  saveStack(doc: Stack): Promise<void>;
  /** Delete by stack uid. */
  deleteStack(uid: string): Promise<void>;

  loadRootCa(): Promise<RootCaRecord | undefined>;
  saveRootCa(rec: RootCaRecord): Promise<void>;

  loadSubCas(): Promise<SubCaRecord[]>;
  /** Sub-CAs are keyed by stack uid. */
  loadSubCa(stack: string): Promise<SubCaRecord | undefined>;
  saveSubCa(rec: SubCaRecord): Promise<void>;
  deleteSubCa(stack: string): Promise<void>;
}

/**
 * Process-memory store — the previous stateless behavior, kept as the default
 * so the engine still runs with no DB wired (tests, one-shot CLI reconcile).
 * Does NOT survive a restart; use SqliteStore / PluginDbStore for durability.
 */
export class InMemoryStore implements PersistenceStore {
  private readonly stacks = new Map<string, Stack>();
  private readonly subCas = new Map<string, SubCaRecord>();
  private rootCa?: RootCaRecord;

  async init(): Promise<void> {}

  async loadStacks(): Promise<Stack[]> {
    return [...this.stacks.values()];
  }
  async saveStack(doc: Stack): Promise<void> {
    this.stacks.set(doc.metadata.uid ?? doc.metadata.name, doc);
  }
  async deleteStack(uid: string): Promise<void> {
    this.stacks.delete(uid);
  }

  async loadRootCa(): Promise<RootCaRecord | undefined> {
    return this.rootCa;
  }
  async saveRootCa(rec: RootCaRecord): Promise<void> {
    this.rootCa = rec;
  }

  async loadSubCas(): Promise<SubCaRecord[]> {
    return [...this.subCas.values()];
  }
  async loadSubCa(stack: string): Promise<SubCaRecord | undefined> {
    return this.subCas.get(stack);
  }
  async saveSubCa(rec: SubCaRecord): Promise<void> {
    this.subCas.set(rec.stack, rec);
  }
  async deleteSubCa(stack: string): Promise<void> {
    this.subCas.delete(stack);
  }
}
