// StackEngine: transport- and storage-agnostic facade to admit, reconcile, view and tear down stacks.
// Desired state and CA material persist via the stores; routed secrets are never persisted.

import { randomUUID } from 'crypto';

import type { InventoryClient } from '../inventory/client.js';
import { mintDevBootstrap, type BootstrapBundle } from './bootstrap.js';
import { collapseStacks, type CollapseResult } from './collapse.js';
import type { CertAuthority, IssuedCert, ServerCert } from './identity.js';
import { resolveStepInputs } from './inputs.js';
import { InMemoryStore, type PersistenceStore } from './persistence.js';
import {
  consoleLogger,
  systemClock,
  type Clock,
  type Dispatcher,
  type FleetAllocator,
  type Logger,
  type Scope,
  type StepDispatch,
} from './ports.js';
import {
  DEFAULT_OPTIONS,
  applyReportedStatuses,
  buildState,
  reconcileToConvergence,
  reconcileWave,
  teardown,
  type ReconcileDeps,
  type ReconcileOptions,
  type ReportedStepStatus,
} from './reconciler.js';
import { parseStack, scopeOf, type Stack } from './schema.js';
import { outputKey, outputKeyPrefix, roleTarget, type StackState } from './state.js';
import { electControlHost, instancesForRole } from './topology.js';
import { validateStack, type ValidationResult } from './validate.js';
import { buildGraph, summarize, type StackGraph, type StackSummary } from './view.js';

/** Thrown when a stack binds a host (rentalId) already owned by another unit. */
export class HostConflictError extends Error {
  constructor(conflicts: { rentalId: string; ownerUid: string; ownerName: string }[]) {
    super(
      `host conflict: ${conflicts
        .map((c) => `"${c.rentalId}" already claimed by ${c.ownerName} (${c.ownerUid})`)
        .join('; ')} — a host may be claimed by only one stack`,
    );
    this.name = 'HostConflictError';
  }
}

/** Emitted when the fleet allocator binds a real device to a provisionCount slot. */
export interface AllocationEvent {
  stackUid: string;
  stackName: string;
  deviceId: string;
  role: string;
  /** The host spec's OS image (e.g. 'debian-12') — used to pick the provision OS. */
  image: string;
  /** The host spec's raw SSH public keys — authorized on the provisioned device. */
  sshKeys: string[];
}

export interface StackEngineDeps {
  dispatcher: Dispatcher;
  logger?: Logger;
  clock?: Clock;
  options?: Partial<ReconcileOptions>;
  /** Durable store for desired state + identity. Defaults to in-memory (non-durable). */
  store?: PersistenceStore;
  /** CA that mints + persists the per-stack sub-CA. Optional — omit for no identity. */
  ca?: CertAuthority;
  /**
   * Called when a stack is revoked (currently: on removal), with its uid.
   * The transport layer wires this to drop any live agent sessions for that
   * stack — open streams aren't re-checked against the revocation set, so
   * without this an already-connected agent would survive its stack's
   * deletion. Optional; omit when there is no live session layer.
   */
  onRevokeStack?: (stackUid: string) => void;
  /**
   * Real inventory client: when set, the reconciler fetches Device records from
   * the brokkr-app API at the start of each wave and patches topology attrs for
   * rentalId-bound hosts with real values (IP, GPU, CPU, RAM). Omit for sim/dev.
   */
  inventoryClient?: InventoryClient;
  /**
   * Fleet allocator: when set, `provisionCount` host slots are bound to real
   * devices drawn from it (persisted, cross-stack exclusive). Omit and
   * provisionCount slots stay synthetic placeholders.
   */
  allocator?: FleetAllocator;
  /**
   * Called once per device the allocator newly binds. The standalone adapter
   * wires this to trigger a real provision via the hub (deploy the machine with
   * the agent cloud-init). Fire-and-forget; never blocks the reconcile wave.
   */
  onAllocate?: (event: AllocationEvent) => void;
  /**
   * Observer mode (pull architecture): the hub does NOT push-dispatch — agents
   * pull composition and self-reconcile on the mesh. `tick()` skips
   * `reconcileWave`; per-step status enters only via `ingestStatus()`. Wire this
   * when a live agent transport is present (the hub is a status observer, not an
   * orchestrator). Omit for the sim/CLI push-dispatch path.
   */
  observeExternalStatus?: boolean;
}

export class StackEngine {
  private readonly stacks = new Map<string, StackState>();
  private readonly deps: ReconcileDeps;
  private readonly store: PersistenceStore;
  private readonly ca?: CertAuthority;
  private readonly onRevokeStack?: (stackUid: string) => void;
  private readonly allocator?: FleetAllocator;
  private readonly onAllocate?: (event: AllocationEvent) => void;
  private initialized = false;

  /**
   * Per-stack set of provision:true claim references that the external
   * broker has signalled as Active. Populated by `activateClaim()` and drained
   * by `reconcileClaims()` via the `provisionClaimResolver` callback wired in
   * the constructor. Using a per-stack map avoids cross-stack
   * reference collisions (two stacks may use the same reference string).
   */
  private readonly activatedProvisionClaims = new Map<string, Set<string>>();

  /**
   * Per-stack serialization. Every operation that mutates a stack's
   * reconcile state across `await` points — a reconcile wave, submit/layer,
   * teardown, pause/resume — runs through `serialize(uid, …)` so two of them can
   * never interleave against the same `state`. Without it, a wave whose dispatch
   * outlives the reconcile interval would be re-entered by the next tick (the
   * `Running` instance re-dispatched while still in flight), and a remove could
   * race an in-flight wave. `busy` lets `tick()` cheaply SKIP a stack that
   * already has an operation running instead of queueing a redundant wave.
   */
  private readonly busy = new Set<string>();
  private readonly opTails = new Map<string, Promise<unknown>>();

  private serialize<T>(uid: string, fn: () => Promise<T>): Promise<T> {
    const prev = (this.opTails.get(uid) ?? Promise.resolve()).catch(() => undefined);
    const result = prev.then(async () => {
      this.busy.add(uid);
      try {
        return await fn();
      } finally {
        this.busy.delete(uid);
      }
    });
    const link = result.then(
      () => undefined,
      () => undefined,
    );
    this.opTails.set(uid, link);
    void link.finally(() => {
      if (this.opTails.get(uid) === link) this.opTails.delete(uid);
    });
    return result;
  }

  constructor(deps: StackEngineDeps) {
    this.deps = {
      dispatcher: deps.dispatcher,
      logger: deps.logger ?? consoleLogger,
      clock: deps.clock ?? systemClock,
      options: { ...DEFAULT_OPTIONS, ...deps.options },
      // Cross-stack capability lookup for stack-provided claims.
      capabilities: (kind) => this.publishedCapability(kind),
      // Broker-activated provision:true claim resolver. The reconciler calls this
      // once per inactive provision claim per wave; returns true when the engine
      // has received an activateClaim() signal for that stack+reference.
      // The stackUid is passed by reconcileClaims so the resolver can look
      // up the right per-stack activation set without cross-stack
      // reference collisions.
      provisionClaimResolver: (stackUid, reference, _kind) =>
        this.activatedProvisionClaims.get(stackUid)?.has(reference) ?? false,
      // Real inventory lookup — optional; omitted means synthetic attrs are used.
      inventoryClient: deps.inventoryClient,
      // A real allocator means unallocated provisionCount slots block Fulfilled.
      allocatorConfigured: deps.allocator != null,
      // Observer mode: skip push-dispatch; status arrives via ingestStatus().
      observeExternalStatus: deps.observeExternalStatus ?? false,
    };
    this.store = deps.store ?? new InMemoryStore();
    this.ca = deps.ca;
    this.onRevokeStack = deps.onRevokeStack;
    this.allocator = deps.allocator;
    this.onAllocate = deps.onAllocate;
  }

  /**
   * Every device id currently claimed across ALL stacks: rentalId-bound
   * hosts plus already-allocated provisionCount slots. The allocator excludes
   * these so a machine is never handed to two stacks.
   */
  private claimedDeviceIds(): Set<string> {
    const taken = new Set<string>();
    for (const state of this.stacks.values()) {
      for (const h of state.hosts) if (!h.unallocated) taken.add(h.id);
    }
    return taken;
  }

  /**
   * Which stack (and role) currently claims each real device id — both
   * allocated provisionCount slots and rentalId-bound hosts. Powers the Fleet
   * view's "allocated to" annotation so an operator can see what the engine bound.
   */
  deviceClaims(): Map<string, { stack: string; uid: string; role: string; allocated: boolean }> {
    const claims = new Map<string, { stack: string; uid: string; role: string; allocated: boolean }>();
    for (const state of this.stacks.values()) {
      for (const h of state.hosts) {
        if (h.unallocated) continue;
        claims.set(h.id, {
          stack: state.spec.metadata.name,
          uid: state.spec.metadata.uid ?? '',
          role: h.roles[0] ?? '',
          allocated: h.slotKey !== undefined, // provisionCount allocation vs rentalId bind
        });
      }
    }
    return claims;
  }

  /**
   * Bind unallocated `provisionCount` slots to real devices from the fleet.
   * Idempotent and stable: an existing allocation is never moved; only empty
   * slots are filled, and only with devices not already claimed elsewhere. The
   * mapping is stamped into `metadata.allocations` and persisted (the durable
   * record), and the in-memory HostInstances are rebound in place so the current
   * wave sees the real ids. A slot with no machine available stays unallocated
   * and is retried on the next wave (e.g. once capacity frees up).
   */
  private async allocateFleet(state: StackState): Promise<void> {
    if (!this.allocator) return;
    const pending = state.hosts.filter((h) => h.unallocated && h.slotKey);
    if (!pending.length) return;

    const taken = this.claimedDeviceIds();
    const available = await this.allocator.availableDevices(taken, {
      stackUid: state.spec.metadata.uid,
      stackName: state.spec.metadata.name,
      tenant: state.spec.metadata.tenant,
      zone: state.spec.metadata.datacenter,
    });
    if (!available.length) {
      this.deps.logger.warn('fleet allocation: no available machines', {
        stack: state.spec.metadata.name,
        needed: pending.length,
      });
      return;
    }

    const allocations = (state.spec.metadata.allocations ??= {});
    const newlyBound: AllocationEvent[] = [];
    for (const host of pending) {
      const deviceId = available.shift();
      if (!deviceId) break; // ran out — remaining slots retry next wave
      allocations[host.slotKey!] = deviceId;
      host.id = deviceId;
      host.name = `node-${deviceId}`;
      host.unallocated = false;
      host.provisioned = false; // has a real rental now
      newlyBound.push({
        stackUid: state.spec.metadata.uid ?? '',
        stackName: state.spec.metadata.name,
        deviceId,
        role: host.roles[0] ?? '',
        image: host.image,
        sshKeys: [...host.sshKeys],
      });
    }

    if (newlyBound.length) {
      // Persist the binding BEFORE provisioning fires, so a crash mid-provision
      // leaves the allocation durable (and the next wave won't re-bind the slot).
      await this.store.saveStack(state.spec);
      this.deps.logger.info('fleet allocation', {
        stack: state.spec.metadata.name,
        allocated: newlyBound.length,
        remaining: pending.length - newlyBound.length,
      });
      // Notify the adapter (e.g. to trigger a real provision via the hub). Once per
      // newly-bound device — a re-bind never happens for an already-allocated slot.
      if (this.onAllocate) for (const e of newlyBound) this.onAllocate(e);
    }
  }

  /**
   * Load durable state: initialize the store + CA, then rehydrate every
   * persisted Stack so reconciliation resumes after a restart. Idempotent.
   * Adapters call this once before starting the reconcile loop.
   */
  async init(): Promise<void> {
    if (this.initialized) return;
    await this.store.init();
    if (this.ca) await this.ca.init();
    const docs = await this.store.loadStacks();
    for (const doc of docs) {
      try {
        // Persisted docs already carry their server-assigned uid; rehydrate by it.
        const uid = doc.metadata.uid ?? randomUUID();
        doc.metadata.uid = uid;
        this.stacks.set(uid, buildState(doc, this.deps.clock));
        if (this.ca) await this.ca.getOrCreateSubCa(uid); // ensure sub-CA cached
      } catch (err) {
        this.deps.logger.error('failed to rehydrate stack', {
          name: doc.metadata.name,
          uid: doc.metadata.uid,
          err: (err as Error).message,
        });
      }
    }
    this.initialized = true;
    if (docs.length) this.deps.logger.info('rehydrated stacks from store', { count: docs.length });
  }

  /** Structural + semantic validation without admitting. */
  validate(input: unknown): ValidationResult {
    try {
      return validateStack(parseStack(input));
    } catch (err) {
      return { ok: false, errors: [`structural: ${(err as Error).message}`], warnings: [] };
    }
  }

  /** Collapse a set of stacks into one unit WITHOUT admitting (dry-run). */
  collapseValidate(docs: unknown[], opts?: { name?: string }): CollapseResult {
    return collapseStacks(docs, { name: opts?.name, clock: this.deps.clock });
  }

  /**
   * Apply multiple stacks ONLY TOGETHER: collapse them into one managed
   * unit (merged graph, one dependency order, one sub-CA, one host set) and admit
   * it atomically. If the set collides or the collapsed graph is not executable,
   * NOTHING is admitted — the returned result carries the errors. On success the
   * unit is admitted under its collapsed name, exactly like submit().
   */
  async collapse(docs: unknown[], opts?: { name?: string }): Promise<CollapseResult> {
    const result = collapseStacks(docs, { name: opts?.name, clock: this.deps.clock });
    if (!result.ok || !result.collapsed) return result;
    await this.submit(result.collapsed);
    return { ...result, graph: this.graph(result.name!) ?? result.graph };
  }

  /**
   * Admit (or replace) a Stack: parse, validate, assign a uid (the
   * canonical identity), enforce the host-ownership guard, build fresh reconcile
   * state, PERSIST the spec, and mint+persist its sub-CA. Throws on invalid input
   * or a host conflict. Returns the admitted uid.
   *
   * Identity: a doc that already carries `metadata.uid` is admitted/replaced under
   * that uid (re-apply, layer, rehydrate). A doc without one gets a fresh UUID —
   * a brand new stack, even if its name matches an existing one. (The CLI
   * load path stamps the prior uid for same-named docs so re-loading is idempotent.)
   */
  async submit(input: unknown): Promise<string> {
    const stack = parseStack(input);
    const uid = stack.metadata.uid ?? randomUUID();
    stack.metadata.uid = uid;
    return this.serialize(uid, () => this.admit(uid, stack));
  }

  /**
   * The state-mutating core of submit, run under the stack's lock (never
   * call directly — go through submit/layer). Assumes `stack.metadata.uid`
   * is set.
   */
  private async admit(uid: string, stack: Stack): Promise<string> {
    // Upgrade nonce: a brand-new uid starts at 1 (or keeps a version carried in
    // from the store on rehydrate); re-admitting an existing uid bumps the
    // version IFF the spec actually changed, so a real upgrade (re-apply/layer)
    // is observable to agents while an idempotent restart-reload is not.
    const existing = this.stacks.get(uid);
    if (existing) {
      const prev = existing.spec.metadata.version ?? 1;
      stack.metadata.version = specChanged(existing.spec, stack) ? prev + 1 : prev;
    } else {
      stack.metadata.version = stack.metadata.version ?? 1;
    }
    this.assertHostsFree(uid, stack);
    const state = buildState(stack, this.deps.clock);
    this.stacks.set(uid, state);
    await this.store.saveStack(stack);
    // Bind provisionCount slots to real fleet machines at admission, so the unit
    // shows allocated hosts immediately rather than only after the first wave.
    await this.allocateFleet(state);
    if (this.ca) await this.ca.getOrCreateSubCa(uid);
    this.deps.logger.info(`admitted stack`, {
      uid,
      name: stack.metadata.name,
      roles: state.roleOrder.length,
      hosts: state.hosts.length,
    });
    return uid;
  }

  /**
   * Dynamically LAYER a stack into an already-admitted unit: collapse the
   * new doc with the unit's current spec (re-resolving provider/consumer edges)
   * and re-admit the merged result under the SAME uid. The incremental, runtime
   * equivalent of submitting a set together — POST a doc to the unit's uid. The
   * merge must be executable (acyclic, fully wired) and must not collide with the
   * existing layers; otherwise nothing changes and the errors are returned.
   */
  async layer(idOrName: string, input: unknown): Promise<CollapseResult> {
    const uid = this.resolveUid(idOrName);
    if (!uid || !this.stacks.has(uid)) {
      return { ok: false, errors: [`stack "${idOrName}" not found`], warnings: [] };
    }
    return this.serialize(uid, async () => {
      // Re-read under the lock — the unit may have changed while we queued.
      const current = this.stacks.get(uid);
      if (!current) return { ok: false, errors: [`stack "${idOrName}" not found`], warnings: [] };
      const result = collapseStacks([current.spec, input], {
        name: current.spec.metadata.name,
        clock: this.deps.clock,
      });
      if (!result.ok || !result.collapsed) return result;
      // Preserve the unit's identity and device bindings across the merge, then re-admit under it.
      result.collapsed.metadata.uid = uid;
      if (current.spec.metadata.allocations) {
        result.collapsed.metadata.allocations = { ...current.spec.metadata.allocations };
      }
      try {
        await this.admit(uid, result.collapsed);
      } catch (err) {
        return { ...result, ok: false, errors: [...result.errors, (err as Error).message] };
      }
      return { ...result, graph: this.graph(uid) ?? result.graph };
    });
  }

  /**
   * Re-image (UPGRADE) an admitted unit: REPLACE its spec wholesale with `input`
   * — typically a doc loaded from a new stack image ref — and re-admit under the
   * SAME uid. Unlike layer(), which MERGES a doc into the unit, this swaps the
   * whole spec: the new image fully defines the composition. The unit's
   * server-owned identity is carried across the swap (its uid and its fleet
   * allocations), so the same devices stay bound and agents observe a version
   * bump IFF the spec actually changed (e.g. a new metadata.image / OCI tag).
   * This is how you change a composition's image tag in place. Throws if the unit
   * is unknown, the input is invalid, or a host conflict arises; returns the
   * unit's (unchanged) uid.
   */
  async upgrade(idOrName: string, input: unknown): Promise<string> {
    const uid = this.resolveUid(idOrName);
    if (!uid || !this.stacks.has(uid)) throw new Error(`stack "${idOrName}" not found`);
    return this.serialize(uid, async () => {
      // Re-read under the lock — the unit may have changed while we queued.
      const current = this.stacks.get(uid);
      if (!current) throw new Error(`stack "${idOrName}" not found`);
      const stack = parseStack(input);
      // Carry the unit's server-owned identity onto the re-imaged spec: keep its
      // uid, and keep its existing device bindings (allocateFleet/expandHosts
      // never move an allocation they can already see, so the same machines stay
      // bound rather than re-allocating from the fleet).
      stack.metadata.uid = uid;
      if (current.spec.metadata.allocations) {
        stack.metadata.allocations = { ...current.spec.metadata.allocations };
      }
      return this.admit(uid, stack);
    });
  }

  /**
   * Enroll an agent: sign its CSR with the Stack's persisted sub-CA and
   * return the per-machine cert + chain. The server side of
   * Enrollment.CheckIn (schemas/stack.proto). Requires a CertAuthority.
   */
  async enroll(stack: string, csrPem: string, rentalId: string): Promise<IssuedCert> {
    if (!this.ca) throw new Error('no CertAuthority configured');
    // `stack` is the uid carried in the agent's bootstrap JWT (the sub-CA key).
    const uid = this.resolveUid(stack);
    if (!uid) throw new Error(`stack "${stack}" not found`);
    // Refuse to mint for a revoked identity even on the bootstrap path: otherwise a
    // revoked (stack, rentalId) holding a still-valid single-use token could
    // obtain a fresh, trusted leaf (the control session would still reject it, but
    // it shouldn't get the cert at all). The control/renewal path checks this too.
    if (this.isAgentRevoked(uid, rentalId)) throw new Error('agent credential revoked');
    return this.ca.signCsr(uid, csrPem, rentalId);
  }

  /** The root CA cert (trust anchor), if a CertAuthority is configured. */
  rootCertPem(): string | undefined {
    return this.ca?.rootCertPem();
  }

  /**
   * Explicitly verify a presented leaf was issued by the stack's sub-CA and
   * is in-validity. The control session calls this so an agent's identity is
   * trusted only after CA-backed verification, never inferred from an unverified
   * cert. False if no CA, the stack is unknown, or the chain doesn't build.
   */
  verifyAgentCert(stack: string, leafPem: string): boolean {
    if (!this.ca) return false;
    const uid = this.resolveUid(stack);
    if (!uid) return false;
    return this.ca.verifyAgentCert(uid, leafPem);
  }

  /**
   * Revocation set (M2), keyed by `${stack}/${rentalId}`. mTLS proves a
   * cert chains to our CA but says nothing about whether we still trust that
   * identity; this is the kill-switch the control session consults on every
   * open. In-memory: leaf certs are short-lived (see the CertAuthority), so
   * a restart's amnesia is bounded by cert expiry rather than indefinite.
   */
  private readonly revokedAgents = new Set<string>();
  /** Whole stacks whose certs are revoked (set on removal). */
  private readonly revokedStacks = new Set<string>();

  /** Revoke a single agent identity — it can no longer open a control session. */
  revokeAgent(stack: string, rentalId: string): void {
    const uid = this.resolveUid(stack) ?? stack;
    this.revokedAgents.add(`${uid}/${rentalId}`);
  }

  /**
   * Revoke every agent of a stack and drop its live sessions. uids are
   * never reused, so this entry is permanent — a straggler cert (valid until its
   * own expiry) can never re-enter even if the uid logic upstream changed.
   */
  revokeStack(stackUid: string): void {
    this.revokedStacks.add(stackUid);
    this.onRevokeStack?.(stackUid); // tear down any live sessions
  }

  /** Whether an agent identity (or its whole stack) has been revoked. */
  isAgentRevoked(stack: string, rentalId: string): boolean {
    const uid = this.resolveUid(stack) ?? stack;
    return this.revokedStacks.has(uid) || this.revokedAgents.has(`${uid}/${rentalId}`);
  }

  /**
   * Mint a TLS serving cert (chaining to the root CA) for the server's own
   * endpoint, so the dev API can run over HTTPS that enrolled agents trust via
   * the same root anchor carried in their bootstrap bundle.
   */
  serverTLS(hosts: string[]): ServerCert | undefined {
    return this.ca?.serverCert(hosts);
  }

  /**
   * Mint a dev bootstrap bundle (auth.json) for one host of a stack — the
   * development substitute for brokkr-API provisioning. The bundle carries the
   * real root CA anchor + a JWT signed by the CA's key (RS256); in dev it is
   * delivered to an agent by cloud-init as its auth.json. The CA
   * is the single trust root for both the JWT and the mTLS endpoint.
   */
  devBootstrap(
    idOrName: string,
    rentalId: string,
    opts: { server: string; seeds?: string[]; meshAdvertise?: string },
  ): BootstrapBundle {
    if (!this.ca) throw new Error('no CertAuthority configured');
    const uid = this.resolveUid(idOrName);
    const graph = uid ? this.graph(uid) : undefined;
    if (!uid || !graph) throw new Error(`stack "${idOrName}" not found`);
    const host = graph.hosts.find((h) => h.id === rentalId);
    if (!host) throw new Error(`host "${rentalId}" is not part of stack "${idOrName}"`);
    // seeds/meshAdvertise are supplied by the caller from the provisioning channel
    // (the fleet) — the engine stays address-blind and never sources an IP.
    return mintDevBootstrap({
      server: opts.server,
      stack: uid, // the uid is the agent's scope (sub-CA key)
      rentalId,
      role: host.roles[0],
      caTrustAnchorPEM: this.ca.rootCertPem(),
      signingKeyPem: this.ca.rootPrivateKeyPem(),
      seeds: opts.seeds,
      meshAdvertise: opts.meshAdvertise,
    });
  }

  /** True if `idOrName` resolves to an admitted stack (by uid or unique name). */
  has(idOrName: string): boolean {
    return this.resolveUid(idOrName) !== undefined;
  }

  list(): StackSummary[] {
    return [...this.stacks.values()].map(summarize);
  }

  graph(idOrName: string): StackGraph | undefined {
    const uid = this.resolveUid(idOrName);
    const state = uid ? this.stacks.get(uid) : undefined;
    return state ? buildGraph(state) : undefined;
  }

  /**
   * The desired-state composition a node pulls via Control.GetComposition
   * — the full Stack as canonical JSON, its version, the role order,
   * and an IDENTITY-ONLY roster (rentalId + roles). Deliberately carries no host
   * addresses and no data keys — addresses are learned peer-to-peer and data keys
   * are gossiped + TOFU-pinned, never vended by the server. The node resolves all
   * input wiring itself from the mesh, so the server resolves (and routes) nothing.
   */
  composition(
    idOrName: string,
  ):
    | { stackJson: string; version: number; roleOrder: string[]; roster: Array<{ rentalId: string; roles: string[] }> }
    | undefined {
    const uid = this.resolveUid(idOrName);
    const state = uid ? this.stacks.get(uid) : undefined;
    if (!state) return undefined;
    return {
      stackJson: JSON.stringify(state.spec),
      version: state.spec.metadata.version ?? 0,
      roleOrder: [...state.roleOrder],
      roster: state.hosts.map((h) => ({ rentalId: h.id, roles: [...h.roles] })),
    };
  }

  /** Resolve a uid for a human name, iff exactly one stack has it (else undefined). */
  uidForName(name: string): string | undefined {
    const matches = [...this.stacks.values()].filter((s) => s.spec.metadata.name === name);
    return matches.length === 1 ? matches[0].spec.metadata.uid : undefined;
  }

  /**
   * Return every (stack uid, role, step name, output name) tuple whose
   * output is absent from the transient wiring table and whose step targets the
   * given host. Called when an agent reconnects so the transport layer can send a
   * FetchOutput for each entry and re-populate `state.outputs` without waiting
   * for the next full reconcile wave.
   *
   * A "missing" output is one for which no value is recorded under ANY producing
   * target — i.e. not just this host's target but any target for that
   * (role, step, output) triple. That covers both PER_HOST steps (where the host
   * IS the producing target) and PER_ROLE steps (where the elected control host
   * is the target but a consumer on this host may still hold a cached copy worth
   * recovering).
   */
  pendingFetchOutputs(hostId: string): Array<{ stack: string; role: string; step: string; output: string }> {
    const results: Array<{ stack: string; role: string; step: string; output: string }> = [];
    for (const state of this.stacks.values()) {
      const uid = state.spec.metadata.uid!;
      // Only consider stacks that include this host.
      if (!state.hosts.some((h) => h.id === hostId)) continue;
      for (const roleName of state.roleOrder) {
        const role = state.spec.spec.roles[roleName];
        for (const step of role.steps) {
          if (!step.outputs || step.outputs.length === 0) continue;
          for (const out of step.outputs) {
            // Check whether ANY target's value is already in the wiring table.
            const prefix = outputKeyPrefix(roleName, step.name, out.name);
            const alreadyPresent = [...state.outputs.keys()].some((k) => k.startsWith(prefix));
            if (!alreadyPresent) {
              results.push({ stack: uid, role: roleName, step: step.name, output: out.name });
            }
          }
        }
      }
    }
    return results;
  }

  /**
   * Record captured outputs received in reply to a FetchOutput request. The
   * transport layer calls this when it receives a StepOutputs message with an
   * empty dispatch_id (the protocol marker for a FetchOutput reply). The values
   * are folded into the transient wiring table keyed by the host that reported
   * them as the producing target.
   */
  recordFetchedOutputs(
    stackUid: string,
    hostId: string,
    role: string,
    step: string,
    outputs: Record<string, string>,
  ): void {
    const state = this.stacks.get(stackUid);
    if (!state) return;
    for (const [name, content] of Object.entries(outputs)) {
      state.outputs.set(outputKey(role, step, name, hostId), content);
    }
    if (Object.keys(outputs).length > 0) {
      this.deps.logger.debug('recorded fetched outputs (FetchOutput recovery)', {
        stack: state.spec.metadata.name,
        hostId,
        role,
        step,
        keys: Object.keys(outputs),
      });
    }
  }

  /**
   * One scheduling pass: reconcile each stack whose own cadence is due.
   * Callers wake this often (sub-second); a stack is only reconciled when
   * its effective interval has elapsed since its last wave — the default
   * (`options.defaultReconcileIntervalMs`, 30s) unless it sets a custom
   * `spec.reconcileIntervalSeconds`. This is what makes the wave dispatch every
   * 30s by default while letting individual stacks poll faster or slower.
   */
  async tick(): Promise<void> {
    const now = this.deps.clock.now();
    const defaultMs = this.deps.options.defaultReconcileIntervalMs;
    for (const [uid, state] of this.stacks) {
      if (state.phase === 'Removing') continue;
      // Already reconciling (or being mutated by a lifecycle op)? Skip this cycle
      // rather than queue an overlapping wave — level-triggered, so the next due
      // tick picks it up. This is what stops a long-running step (dispatch > the
      // reconcile interval) from being re-dispatched while still in flight.
      if (this.busy.has(uid)) continue;
      const custom = state.spec.spec.reconcileIntervalSeconds;
      const effectiveMs = custom !== undefined ? custom * 1000 : defaultMs;
      if ((state.lastReconciledAt ?? 0) + effectiveMs > now) continue; // not due yet
      await this.serialize(uid, async () => {
        // Fleet allocation (→ provision) runs in both modes: it's how host slots
        // bind to real machines and get the agent deployed.
        await this.allocateFleet(state);
        // Observer mode: the mesh reconciles; the hub never pushes work. Per-step
        // status arrives via ingestStatus(). We still recompute phases here so a
        // freshly-allocated stack with no reports yet reads Reconciling (not stale).
        if (this.deps.observeExternalStatus) {
          applyReportedStatuses(state, [], this.deps);
        } else {
          await reconcileWave(state, this.deps);
        }
      });
    }
  }

  /**
   * Observer mode (pull architecture): fold an agent's advisory StatusReport into
   * the read model + roll phases up. Serialized against the stack's reconcile ops
   * so it can't interleave with allocation/teardown. No-op for an unknown stack.
   */
  async ingestStatus(uid: string, facts: readonly ReportedStepStatus[]): Promise<void> {
    if (!this.stacks.has(uid)) return;
    await this.serialize(uid, async () => {
      const state = this.stacks.get(uid);
      if (state) applyReportedStatuses(state, facts, this.deps);
    });
  }

  /** Drive one Stack to a terminal state (standalone one-shot path). */
  async reconcile(name: string): Promise<StackGraph> {
    const uid = this.requireUid(name);
    return this.serialize(uid, async () => {
      const state = this.stacks.get(uid)!;
      await this.allocateFleet(state);
      await reconcileToConvergence(state, this.deps);
      return buildGraph(state);
    });
  }

  /** Suspend reconciliation (spec.paused semantics) without dropping state. Persisted. */
  /**
   * Signal that a data-center-provisioned (`provision: true`) claim has reached
   * Active state. Called by the external broker integration (or a test fixture)
   * when the broker confirms the claim is fulfilled. The next reconcile wave will
   * see the claim as Active and allow dependent steps to dispatch.
   *
   * `idOrName` — the stack uid or human name.
   * `reference` — the claim's `reference` field from `spec.requires[]`.
   *
   * Throws if the stack is not found or does not declare a provision:true
   * claim with the given reference.
   */
  activateClaim(idOrName: string, reference: string): void {
    const uid = this.requireUid(idOrName);
    const state = this.stacks.get(uid)!;
    const claim = state.claims.get(reference);
    if (!claim) {
      throw new Error(`stack "${idOrName}" has no claim with reference "${reference}"`);
    }
    if (!claim.provision) {
      throw new Error(
        `claim "${reference}" in stack "${idOrName}" is not a provision:true claim; ` +
          `only broker-provisioned claims can be externally activated`,
      );
    }
    // Record the activation; reconcileClaims picks it up on the next wave.
    let activated = this.activatedProvisionClaims.get(uid);
    if (!activated) {
      activated = new Set();
      this.activatedProvisionClaims.set(uid, activated);
    }
    activated.add(reference);
    this.deps.logger.info(`provision claim queued for activation`, {
      stack: state.spec.metadata.name,
      reference,
      kind: claim.kind,
    });
  }

  async pause(name: string): Promise<void> {
    const uid = this.requireUid(name);
    await this.serialize(uid, async () => {
      const state = this.stacks.get(uid)!;
      state.spec.spec.paused = true;
      await this.store.saveStack(state.spec);
    });
  }

  async resume(name: string): Promise<void> {
    const uid = this.requireUid(name);
    await this.serialize(uid, async () => {
      const state = this.stacks.get(uid)!;
      state.spec.spec.paused = false;
      await this.store.saveStack(state.spec);
    });
  }

  /**
   * Dispatch a lifecycle event (evacuate / rejoin / degraded) to every role in
   * the stack that declares a handler for it. Steps in the handler are
   * dispatched concurrently via the same dispatcher as the reconcile wave but
   * outside of the main wave cycle. Returns the number of step dispatches issued.
   */
  async dispatchLifecycleEvent(
    name: string,
    event: 'evacuate' | 'rejoin' | 'degraded',
    opts: { hostId?: string } = {},
  ): Promise<number> {
    const uid = this.requireUid(name);
    return this.serialize(uid, async () => {
      const state = this.stacks.get(uid)!;
      const handlerKey = event === 'evacuate' ? 'onEvacuate' : event === 'rejoin' ? 'onRejoin' : 'onDegraded';
      const activeClaims = new Set([...state.claims.values()].filter((c) => c.active).map((c) => c.reference));

      // Group dispatches by (host, role) so we can emit one DispatchEvent
      // ServerMessage per affected agent carrying all its handler_steps —
      // that's what the agent's onEvacuate/onRejoin/onDegraded handler sees
      // on the wire. Falls back to per-step dispatch when the dispatcher
      // doesn't implement the grouped event API (e.g. the simulator).
      type Group = { hostId: string; role: string; steps: StepDispatch[] };
      const groups = new Map<string, Group>();
      const pushStep = (hostId: string, roleName: string, step: StepDispatch): void => {
        const key = `${hostId}::${roleName}`;
        const g = groups.get(key) ?? { hostId, role: roleName, steps: [] };
        g.steps.push(step);
        groups.set(key, g);
      };

      for (const roleName of state.roleOrder) {
        const role = state.spec.spec.roles[roleName];
        const handler = role.lifecycle?.[handlerKey];
        if (!handler) continue;

        for (const step of handler.steps) {
          const scope = scopeOf(step.executor);
          const hostTargets = (
            scope === 'PER_ROLE'
              ? (() => {
                  const roleState = state.roles.get(roleName)!;
                  const control = electControlHost(state.hosts, roleName, roleState.controlHostId);
                  return control ? [{ targetId: roleTarget(roleName), host: control }] : [];
                })()
              : instancesForRole(state.hosts, roleName).map((h) => ({ targetId: h.id, host: h }))
          ).filter((t) => !opts.hostId || t.host.id === opts.hostId); // per-host (drain/delete) filter

          for (const target of hostTargets) {
            const ctx = {
              stack: state.spec,
              outputs: state.outputs,
              activeClaims,
              capabilities: this.deps.capabilities,
              hosts: state.hosts,
              role: roleName,
              host: target.host,
              scope: scope as Scope,
            };
            const resolved = resolveStepInputs(step.inputs ?? [], ctx);
            if (resolved.blockedReason) continue;

            const d: StepDispatch = {
              dispatchId: `${state.spec.metadata.name}-lifecycle-${event}-${roleName}-${step.name}-${target.targetId}-${state.dispatchSeq++}`,
              stack: state.spec.metadata.name,
              role: roleName,
              step: step.name,
              executor: step.executor,
              scope: scope as Scope,
              image: step.image ?? '',
              command: step.command ?? '',
              path: step.path ?? '',
              stackImage: state.spec.metadata.image ?? '',
              hostId: target.host.id,
              inputs: resolved.inputs,
              outputs: (step.outputs ?? []).map((o) => ({ name: o.name, path: o.path })),
              teardown: false,
              context: {
                BROKKR_STACK_NAME: state.spec.metadata.name,
                BROKKR_STACK_VERSION: String(state.spec.metadata.version ?? 1),
                BROKKR_TENANT: state.spec.metadata.tenant,
                BROKKR_DATACENTER: state.spec.metadata.datacenter,
                BROKKR_ROLE: roleName,
                BROKKR_HOST_NAME: target.host.name,
                BROKKR_HOST_IP: target.host.attrs.ip,
                BROKKR_HOST_ID: target.host.id,
                BROKKR_LIFECYCLE_EVENT: event,
              },
            };
            pushStep(target.host.id, roleName, d);
          }
        }
      }

      const dispatcher = this.deps.dispatcher;
      const dispatches: Promise<void>[] = [];
      let stepCount = 0;
      for (const group of groups.values()) {
        stepCount += group.steps.length;
        const onErr = (err: unknown): void => {
          this.deps.logger.error('lifecycle dispatch failed', {
            event,
            host: group.hostId,
            role: group.role,
            steps: group.steps.map((s) => s.step),
            err: String(err),
          });
        };
        if (typeof dispatcher.dispatchEvent === 'function') {
          // Grouped lifecycle emit: one DispatchEvent ServerMessage per agent.
          dispatches.push(
            dispatcher
              .dispatchEvent({ hostId: group.hostId, role: group.role, event, steps: group.steps })
              .then(() => undefined, onErr),
          );
        } else {
          // Fallback: per-step dispatch (preserves engine behavior for dispatchers
          // that don't model the lifecycle grouping, like the in-process simulator).
          for (const step of group.steps) {
            dispatches.push(dispatcher.dispatch(step).then(() => undefined, onErr));
          }
        }
      }
      await Promise.all(dispatches);
      return stepCount;
    });
  }

  /**
   * Release ONE fleet-allocated host from a stack: drop its slot binding so the
   * slot reverts to unallocated, and the next reconcile wave re-allocates a fresh
   * machine into it (which then runs the role's steps and re-joins the cluster).
   * The caller is responsible for evacuating the host first (dispatchLifecycleEvent
   * 'evacuate') and for releasing the underlying device back to inventory.
   *
   * The stack version is intentionally NOT bumped: existing agents keep their
   * run-once journals (so healthy nodes are not re-executed), while the brand-new
   * machine — having no journal — runs the role's steps and joins. Throws if the
   * host is unknown or is a fixed rentalId host (not a fleet slot). Returns the
   * freed slot key + the device id that was bound to it.
   */
  async releaseHostSlot(idOrName: string, hostId: string): Promise<{ slotKey: string; deviceId: string }> {
    const uid = this.requireUid(idOrName);
    return this.serialize(uid, async () => {
      const state = this.stacks.get(uid)!;
      const host = state.hosts.find((h) => h.id === hostId);
      if (!host) throw new Error(`host "${hostId}" not found in stack "${idOrName}"`);
      if (!host.slotKey) {
        throw new Error(`host "${hostId}" is a fixed rentalId host, not a fleet-allocated slot — can't release it`);
      }
      const slotKey = host.slotKey;
      // Free the slot in the persisted spec; rebuilding state leaves it
      // unallocated so the reconcile loop binds a fresh machine next wave.
      const spec = state.spec;
      if (spec.metadata.allocations) delete spec.metadata.allocations[slotKey];
      this.stacks.set(uid, buildState(spec, this.deps.clock));
      await this.store.saveStack(spec);
      this.deps.logger.info('released host slot', { uid, name: spec.metadata.name, host: hostId, slot: slotKey });
      return { slotKey, deviceId: hostId };
    });
  }

  /**
   * Tear down and remove a Stack: run teardown to completion, then drop
   * in-memory state, the persisted spec, and the sub-CA (scoped revocation).
   * Returns false (and keeps everything) if teardown hit DegradedOnRemoval.
   */
  async remove(idOrName: string): Promise<boolean> {
    const uid = this.requireUid(idOrName);
    return this.serialize(uid, async () => {
      const state = this.stacks.get(uid);
      if (!state) return true; // already gone (a queued remove that lost the race)
      const done = await teardown(state, this.deps);
      if (done) {
        this.stacks.delete(uid);
        this.activatedProvisionClaims.delete(uid);
        await this.store.deleteStack(uid);
        if (this.ca) await this.ca.removeSubCa(uid);
        // Revoke the stack's credentials: dropping the sub-CA doesn't stop
        // already-issued leaves (they still chain to the root), so explicitly
        // revoke and sever any live agent sessions for this (now-gone) stack.
        this.revokeStack(uid);
      }
      return done;
    });
  }

  /**
   * The published surfaces of a capability of `kind` provided by any admitted
   * stack, or undefined if none has published it yet. The binding is by
   * capability kind: a consumer's `requires` of kind K is satisfied by any
   * stack exporting a `capabilities` entry of kind K (stack-provided
   * claims). Data-center-provisioned capabilities are out of scope.
   */
  private publishedCapability(kind: string): Record<string, string> | undefined {
    for (const state of this.stacks.values()) {
      for (const cap of state.spec.spec.capabilities ?? []) {
        if (cap.kind !== kind) continue;
        const surfaces = state.publishedExports[cap.name];
        if (surfaces && Object.keys(surfaces).length > 0) return surfaces;
      }
    }
    return undefined;
  }

  private requireUid(idOrName: string): string {
    const uid = this.resolveUid(idOrName);
    if (!uid) throw new Error(`stack "${idOrName}" not found`);
    return uid;
  }

  /**
   * Resolve an id to a canonical uid: a direct uid match wins; otherwise a unique
   * human name resolves (an ambiguous or unknown name → undefined). uid is the
   * sole identity — name resolution is a convenience for humans and dev tooling.
   */
  private resolveUid(idOrName: string): string | undefined {
    if (this.stacks.has(idOrName)) return idOrName;
    return this.uidForName(idOrName);
  }

  /**
   * Host-ownership guard: reject if any bound host (rentalId) in `stack` is
   * already claimed by a DIFFERENT unit. provisionCount groups synthesize ids and
   * claim no specific machine, so they are exempt. Re-applying/layering under the
   * same uid never conflicts with itself.
   */
  private assertHostsFree(uid: string, stack: Stack): void {
    const conflicts: { rentalId: string; ownerUid: string; ownerName: string }[] = [];
    for (const host of stack.spec.hosts) {
      if (host.rentalId === undefined) continue;
      for (const [otherUid, state] of this.stacks) {
        if (otherUid === uid) continue;
        if (state.spec.spec.hosts.some((h) => h.rentalId === host.rentalId)) {
          conflicts.push({ rentalId: host.rentalId, ownerUid: otherUid, ownerName: state.spec.metadata.name });
        }
      }
    }
    if (conflicts.length) throw new HostConflictError(conflicts);
  }
}

/**
 * Whether two stack docs differ in anything that warrants a version bump.
 * Compares everything except the server-owned `metadata.version` (and `uid`,
 * which is identical here) — so an idempotent re-admit of the same spec is a
 * no-op, while a re-apply or layer that changes the spec bumps the version.
 */
export function specChanged(a: Stack, b: Stack): boolean {
  const strip = (c: Stack) =>
    JSON.stringify({ ...c, metadata: { ...c.metadata, version: undefined, allocations: undefined } });
  return strip(a) !== strip(b);
}

export type { Stack };
