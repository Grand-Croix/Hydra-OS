import type {
  GateRegisterOptions,
  HydraOsGateHandler,
  HydraOsGateMap,
  HydraOsGateName,
  PluginGateBus,
} from '@hydrahost/plugin-sdk';
import { GateRegistrationDeniedError, LifecycleGateDeferral, LifecycleGateRejection } from '@hydrahost/plugin-sdk';
import { Injectable, Logger, Optional } from '@nestjs/common';

import { ContextService } from '../common/context/context.service';
import { getErrorMessage } from '../common/error-utils';

export class GateUnavailableError extends Error {
  constructor(
    public readonly gate: HydraOsGateName,
    public readonly pluginId: string,
  ) {
    super(`Gate "${gate}" handler from plugin "${pluginId}" is unavailable (circuit breaker open)`);
    this.name = 'GateUnavailableError';
  }
}

// the bus names the plugin from its scoped registration, so a handler cannot claim another plugin's deferral
export class AttributedGateDeferral extends LifecycleGateDeferral {
  constructor(
    reason: string,
    public readonly pluginId: string,
  ) {
    super(reason);
  }
}

export function deferringPlugin(error: LifecycleGateDeferral): string | null {
  return error instanceof AttributedGateDeferral ? error.pluginId : null;
}

interface RegisteredGate {
  run: (payload: unknown) => void | Promise<void>;
  priority: number;
  pluginId: string;
}

export interface RunGateOptions {
  override?: boolean;
  overrideBy?: string;
}

const FAULT_TRIP_THRESHOLD = 5;
const FAULT_WINDOW_MS = 60_000;

interface BreakerState {
  consecutive: number;
  firstAt: number;
}

// the first veto or deferral decides a gate, so a tie must not depend on registration order or host locale
function comparePluginIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

@Injectable()
export class HostPluginGateBus {
  private readonly logger = new Logger(HostPluginGateBus.name);
  private readonly gates = new Map<HydraOsGateName, RegisteredGate[]>();
  private readonly allowlist = new Map<string, ReadonlySet<string>>();
  private readonly breakers = new Map<string, BreakerState>();
  private readonly failClosedGates = new Set<HydraOsGateName>();

  constructor(@Optional() private readonly context?: ContextService) {}

  markFailClosed(gate: HydraOsGateName): void {
    this.failClosedGates.add(gate);
  }

  authorize(pluginId: string, allowedGates: readonly string[] = []): void {
    this.allowlist.set(pluginId, new Set(allowedGates));
  }

  scopedFor(pluginId: string): PluginGateBus {
    return {
      register: (gate, handler, opts) => this.registerFor(pluginId, gate, handler, opts),
    };
  }

  private registerFor<G extends HydraOsGateName>(
    pluginId: string,
    gate: G,
    handler: HydraOsGateHandler<G>,
    opts?: GateRegisterOptions,
  ): () => void {
    if (!this.allowlist.get(pluginId)?.has(gate)) {
      this.logger.warn(`Refused gate registration: plugin "${pluginId}" not authorized for gate "${gate}"`);
      throw new GateRegistrationDeniedError(pluginId, gate);
    }

    const entry: RegisteredGate = {
      run: (payload) => handler(payload as HydraOsGateMap[G]),
      priority: opts?.priority ?? 0,
      pluginId,
    };

    const handlers = this.gates.get(gate) ?? [];
    handlers.push(entry);
    handlers.sort((a, b) => a.priority - b.priority || comparePluginIds(a.pluginId, b.pluginId));
    this.gates.set(gate, handlers);
    this.logger.log(`Registered gate "${gate}" for plugin "${pluginId}" (priority ${entry.priority})`);

    return () => {
      const current = this.gates.get(gate);
      if (!current) return;
      const idx = current.indexOf(entry);
      if (idx !== -1) current.splice(idx, 1);
    };
  }

  async runGate<G extends HydraOsGateName>(gate: G, payload: HydraOsGateMap[G], opts?: RunGateOptions): Promise<void> {
    if (opts?.override) {
      // Audit trail: a privileged bypass must record who forced past a veto and for what.
      this.logger.warn(
        `Gate "${gate}" bypassed by admin override` +
          (opts.overrideBy ? ` by "${opts.overrideBy}"` : '') +
          ` - context=${this.auditContext(payload)}`,
      );
      return;
    }
    const handlers = this.gates.get(gate);
    if (!handlers || handlers.length === 0) return;
    for (const { run, pluginId } of [...handlers]) {
      if (this.isTripped(pluginId, gate)) {
        if (this.failClosedGates.has(gate)) {
          this.logger.error(`Failing gate "${gate}" closed: plugin "${pluginId}" handler unavailable (breaker open)`);
          throw new GateUnavailableError(gate, pluginId);
        }
        this.logger.error(`Skipping gate "${gate}" handler from plugin "${pluginId}": circuit breaker open`);
        continue;
      }
      try {
        await run(payload);
        this.reset(pluginId, gate);
      } catch (error) {
        if (error instanceof LifecycleGateRejection) {
          this.logger.warn(
            `Gate "${gate}" vetoed by plugin "${pluginId}" (requestId=${this.requestId}): ${error.reason}`,
          );
        } else if (error instanceof LifecycleGateDeferral) {
          this.logger.log(
            `Gate "${gate}" deferred by plugin "${pluginId}" (requestId=${this.requestId}): ${error.reason}`,
          );
          throw new AttributedGateDeferral(error.reason, pluginId);
        } else {
          this.recordFault(pluginId, gate, error);
        }
        throw error;
      }
    }
  }

  private static readonly AUDIT_FIELDS = ['jobId', 'deploymentId', 'deviceId', 'organizationId', 'customerUserId'];

  private auditContext(payload: unknown): string {
    if (!payload || typeof payload !== 'object') return '{}';
    const record = payload as Record<string, unknown>;
    const fields = HostPluginGateBus.AUDIT_FIELDS.filter((key) => record[key] !== undefined).map(
      (key) => `${key}=${String(record[key])}`,
    );
    return `{${fields.join(', ')}}`;
  }

  private breakerKey(pluginId: string, gate: HydraOsGateName): string {
    return `${pluginId} ${gate}`;
  }

  private isTripped(pluginId: string, gate: HydraOsGateName): boolean {
    const state = this.breakers.get(this.breakerKey(pluginId, gate));
    if (!state) return false;
    if (Date.now() - state.firstAt > FAULT_WINDOW_MS) {
      this.breakers.delete(this.breakerKey(pluginId, gate));
      return false;
    }
    return state.consecutive >= FAULT_TRIP_THRESHOLD;
  }

  private recordFault(pluginId: string, gate: HydraOsGateName, error: unknown): void {
    const key = this.breakerKey(pluginId, gate);
    const now = Date.now();
    const state = this.breakers.get(key);
    if (!state || now - state.firstAt > FAULT_WINDOW_MS) {
      this.breakers.set(key, { consecutive: 1, firstAt: now });
    } else {
      state.consecutive += 1;
    }
    this.logger.error(
      `Gate "${gate}" handler from plugin "${pluginId}" crashed (requestId=${this.requestId}): ${getErrorMessage(error)}`,
    );
  }

  private reset(pluginId: string, gate: HydraOsGateName): void {
    this.breakers.delete(this.breakerKey(pluginId, gate));
  }

  private get requestId(): string {
    return this.context?.requestId ?? 'none';
  }
}
