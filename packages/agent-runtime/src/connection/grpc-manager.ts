import { readFile, rm } from 'node:fs/promises';

import {
  Backoff,
  createSiblingTransportPool,
  createTransportPool,
  CredentialHolder,
  DEFAULT_AGENT_CREDENTIAL_PATH,
  deriveGrpcAddress,
  makeLogger,
  mergeHostsEntries,
  parseHostsFileContent,
  sleepWithAbort,
  TokenRenewer,
  writeZctrlHostsBlock,
  zodWorkResponseToProto,
  type AgentConfig,
  type AgentServiceClient,
  type HostsEntry,
  type TransportPool,
} from '@repo/agent-channel-client';
import { getErrorMessage } from '@repo/utils';
import type { TraceSender } from '../telemetry/relay-exporter';
import {
  exchangeBootstrapToken,
  persistCredential,
  readBootstrapToken,
  readPersistedCredential,
  type BootstrapExchangeOptions,
} from './agent-credential';
import { LogShipper } from './log-shipper';
import { createResultReporter, type ResultReporter } from './result-reporter';
import { runSession, type SessionRuntime } from './session';
import { createTraceSender } from './trace-shipper';
const logger = makeLogger('grpc-manager');

// eslint-disable-next-line turbo/no-undeclared-env-vars
const HOSTS_FILE_PATH = process.env.BROKKR_HOSTS_FILE ?? '/etc/hosts';

let hostsRefreshQueue = Promise.resolve();

// /etc/hosts is a fallback channel; unprivileged-agent EPERM must not tear down the topology callback.
export function refreshHostsFile(
  hostsEntries: ReadonlyArray<HostsEntry>,
  hostsPath: string = HOSTS_FILE_PATH,
): Promise<void> {
  if (hostsEntries.length === 0) {
    return Promise.resolve();
  }

  const refresh = hostsRefreshQueue.then(async () => {
    try {
      const original = await readFile(hostsPath, 'utf8');
      const existing = parseHostsFileContent(original)?.entries ?? [];
      await writeZctrlHostsBlock(hostsPath, original, mergeHostsEntries(existing, hostsEntries));
    } catch (err) {
      logger.warn('failed to refresh /etc/hosts on topology update', {
        hosts_path: hostsPath,
        err: getErrorMessage(err),
      });
    }
  });
  hostsRefreshQueue = refresh.catch(() => undefined);
  return refresh;
}

interface SessionTask {
  abort: AbortController;
}

export type LiveClientProvider = () => AgentServiceClient | null;

export interface GrpcConnectionManagerOptions extends SessionRuntime {
  onSessionAccepted?: (liveClient: LiveClientProvider) => void;
  onHostsEntries?: (hostsEntries: ReadonlyArray<HostsEntry>) => void;
  // An app-supplied callback; never serialized.
  /** Called after every topology reconcile so callers can update out-of-band confirm targets. */
  onZctrlTopology?: (zctrlUrls: readonly string[]) => void;
}

export class GrpcConnectionManager {
  private readonly credentials: CredentialHolder;
  private readonly pool: TransportPool;
  // Log/trace shipping only -- see createSiblingTransportPool.
  private readonly telemetryPool: TransportPool;
  private readonly reporter: ResultReporter;
  private readonly sessions = new Map<string, SessionTask>();
  private readonly permanentlyRejected = new Set<string>();
  private readonly logShipper: LogShipper;
  private readonly tokenRenewer: TokenRenewer;
  private stopped = false;
  private liveClientCursor = 0;
  private readonly globalAbort = new AbortController();
  private keepAliveTimer: ReturnType<typeof setInterval> | null = null;

  readonly traceSender: TraceSender;

  constructor(
    private readonly config: AgentConfig,
    private readonly options: GrpcConnectionManagerOptions,
  ) {
    this.credentials = new CredentialHolder(config.auth.token ?? null);
    this.pool = createTransportPool(config, this.credentials);
    this.telemetryPool = createSiblingTransportPool(this.pool, config, this.credentials);
    // Result reporting stays on the session pool: it is request/response, low
    // volume, and not amplified by session failure the way log shipping is.
    this.reporter = createResultReporter(this.pool, { deadlineMs: config.agent.rpc_deadline_ms });
    this.logShipper = new LogShipper({
      deviceId: config.device_id,
      pool: this.telemetryPool,
    });
    this.tokenRenewer = new TokenRenewer({
      deviceId: config.device_id,
      pool: this.pool,
      intervalMs: config.agent.token_renew_interval_ms,
      credentials: this.credentials,
    });
    this.traceSender = createTraceSender({ deviceId: config.device_id, pool: this.telemetryPool });
  }

  // Rejects when a bootstrap exchange is refused; the caller must exit, since no usable credential exists.
  async start(): Promise<void> {
    if (this.stopped) {
      throw new Error('GrpcConnectionManager is single-shot; construct a new instance after stop()');
    }
    this.keepAliveTimer = setInterval(() => {}, 60_000);
    const initial = this.config.bridges.map((b) =>
      deriveGrpcAddress(b.address, { insecure: this.config.insecure, override: b.grpc_address }),
    );
    try {
      await this.acquireCredential(initial);
    } catch (err) {
      this.stop();
      throw err;
    }
    if (this.stopped) return;
    this.logShipper.start();
    this.tokenRenewer.start();
    this.reconcile(initial);
  }

  private async acquireCredential(addresses: readonly string[]): Promise<void> {
    const bootstrapPath = this.config.auth.bootstrap_token_file;
    if (bootstrapPath === undefined) return;
    const credentialPath = this.config.auth.credential_path ?? DEFAULT_AGENT_CREDENTIAL_PATH;
    this.credentials.persistTo((credential) => persistCredential(credentialPath, credential));

    const persisted = await this.loadPersistedCredential(credentialPath);
    if (persisted !== null) {
      this.credentials.use(persisted);
      logger.info('using persisted agent credential', { credential_path: credentialPath });
      return;
    }

    this.credentials.use(await readBootstrapToken(bootstrapPath));
    const credential = await exchangeBootstrapToken(this.exchangeOptions(addresses));
    if (credential === null) return;
    try {
      await this.credentials.apply(credential);
    } catch (err) {
      logger.error('failed to persist agent credential; it is in use until restart', {
        credential_path: credentialPath,
        err: getErrorMessage(err),
      });
    }
    try {
      await rm(bootstrapPath, { force: true });
    } catch (err) {
      logger.warn('failed to delete the consumed bootstrap token file', {
        bootstrap_token_file: bootstrapPath,
        err: getErrorMessage(err),
      });
    }
    logger.info('bootstrap token exchanged for agent credential', { expires_in_s: credential.expiresInS });
  }

  private async loadPersistedCredential(path: string): Promise<string | null> {
    try {
      return (await readPersistedCredential(path))?.token ?? null;
    } catch (err) {
      logger.warn('persisted agent credential unreadable, falling back to the bootstrap token', {
        credential_path: path,
        err: getErrorMessage(err),
      });
      return null;
    }
  }

  private exchangeOptions(addresses: readonly string[]): BootstrapExchangeOptions {
    return {
      pool: this.pool,
      addresses,
      backoff: new Backoff({
        initial_ms: this.config.agent.reconnect_backoff_initial_ms,
        max_ms: this.config.agent.reconnect_backoff_max_ms,
        min_ms: this.config.agent.reconnect_backoff_initial_ms,
      }),
      signal: this.globalAbort.signal,
    };
  }

  private deriveZctrlUrl(address: string): string {
    const override = this.config.bridges.find((b) => b.address === address)?.grpc_address;
    return deriveGrpcAddress(address, { insecure: this.config.insecure, override });
  }

  stop(): void {
    this.stopped = true;
    if (this.keepAliveTimer) {
      clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }
    this.logShipper.stop();
    this.tokenRenewer.stop();
    this.globalAbort.abort();
    for (const [addr, task] of this.sessions.entries()) {
      logger.info('stopping gRPC session', { address: addr });
      task.abort.abort();
    }
    this.sessions.clear();
  }

  private reconcile(addresses: readonly string[]): void {
    const desired = new Set(addresses);

    for (const [addr, task] of this.sessions.entries()) {
      if (!desired.has(addr)) {
        logger.info('removing gRPC session (topology)', { address: addr });
        task.abort.abort();
        this.sessions.delete(addr);
        this.pool.removeZctrl(addr);
        this.telemetryPool.removeZctrl(addr);
      }
    }

    for (const addr of desired) {
      if (this.permanentlyRejected.has(addr)) {
        logger.debug('skipping permanently rejected zone controller', { address: addr });
        continue;
      }
      if (!this.sessions.has(addr)) {
        logger.info('adding gRPC session', { address: addr });
        this.startSessionLoop(addr);
      }
    }

    this.options.onZctrlTopology?.([...desired]);
  }

  private startSessionLoop(zctrlAddr: string): void {
    const abort = new AbortController();
    this.sessions.set(zctrlAddr, { abort });

    const onGlobal = () => abort.abort();
    this.globalAbort.signal.addEventListener('abort', onGlobal, { once: true });

    const backoff = new Backoff({
      initial_ms: this.config.agent.reconnect_backoff_initial_ms,
      max_ms: this.config.agent.reconnect_backoff_max_ms,
      min_ms: this.config.agent.reconnect_backoff_initial_ms,
    });

    const loop = async () => {
      while (!abort.signal.aborted && !this.stopped) {
        let registeredAtMs: number | null = null;
        try {
          const client = this.pool.getClient(zctrlAddr);

          const result = await runSession(
            client,
            zctrlAddr,
            this.config,
            this.reporter,
            {
              onRegistered: (endpoints) => {
                registeredAtMs = Date.now();
                // Empty = zone-controller Redis sick; skip to avoid reconnect storm.
                if (endpoints.length > 0) {
                  this.reconcile(endpoints.map((e) => this.deriveZctrlUrl(e.address)));
                }
                this.options.onSessionAccepted?.(() => this.liveClient());
                void this.flushOutbox(zctrlAddr);
              },
              onTopologyUpdate: (endpoints, hostsEntries) => {
                this.options.onHostsEntries?.(hostsEntries);
                if (endpoints.length > 0) {
                  this.reconcile(endpoints.map((e) => this.deriveZctrlUrl(e.address)));
                }
              },
            },
            abort.signal,
            {
              agentVersion: this.options.agentVersion,
              registry: this.options.registry,
              ...(this.options.outbox === undefined ? {} : { outbox: this.options.outbox }),
              ...(this.options.collectRegistrationFacts === undefined
                ? {}
                : { collectRegistrationFacts: this.options.collectRegistrationFacts }),
            },
          );

          if (result.permanent) {
            logger.warn('gRPC session permanently rejected, evicting', {
              address: zctrlAddr,
            });
            this.permanentlyRejected.add(zctrlAddr);
            this.sessions.delete(zctrlAddr);
            this.pool.removeZctrl(zctrlAddr);
            this.telemetryPool.removeZctrl(zctrlAddr);
            break;
          }

          if (abort.signal.aborted || this.stopped) break;

          // Reset backoff only after a sustained-healthy session — an accept-then-drop zone controller would otherwise zero the attempt counter every cycle and reconnect-storm.
          if (registeredAtMs !== null && Date.now() - registeredAtMs >= this.config.agent.heartbeat_interval_ms) {
            backoff.reset();
          }

          const delay = backoff.next();
          logger.info('gRPC reconnecting after backoff', {
            address: zctrlAddr,
            delay_ms: delay,
          });

          await sleepWithAbort(delay, abort.signal);
        } catch (err) {
          logger.error('session loop iteration threw, retrying after max backoff', {
            address: zctrlAddr,
            err: getErrorMessage(err),
          });
          await sleepWithAbort(this.config.agent.reconnect_backoff_max_ms, abort.signal);
        }
      }

      this.globalAbort.signal.removeEventListener('abort', onGlobal);
    };

    void loop().catch((err: unknown) => {
      logger.error('session loop crashed; clearing zone controller', {
        address: zctrlAddr,
        err: getErrorMessage(err),
      });
      abort.abort();
      this.sessions.delete(zctrlAddr);
    });
  }

  // Results parked while the link was down (e.g. after a network apply) ride the fresh session.
  private async flushOutbox(zctrlAddr: string): Promise<void> {
    if (this.options.outbox === undefined) return;
    try {
      await this.options.outbox.flush((response) =>
        this.reporter.reportResult(zodWorkResponseToProto(response), { preferredZctrl: zctrlAddr }),
      );
    } catch (err) {
      logger.warn('outbox flush failed', { address: zctrlAddr, err: getErrorMessage(err) });
    }
  }

  // Round-robin, not pinned to index 0 — pinning would exhaust the phone-home retry ladder against one stale zone controller.
  private liveClient(): AgentServiceClient | null {
    const sessionAddrs = [...this.sessions.keys()];
    const source = sessionAddrs.length > 0 ? sessionAddrs : this.pool.listAddresses();
    const candidates = source.filter((addr) => !this.permanentlyRejected.has(addr));
    if (candidates.length === 0) return null;
    const addr = candidates[this.liveClientCursor % candidates.length]!;
    this.liveClientCursor++;
    return this.pool.getClient(addr);
  }
}
