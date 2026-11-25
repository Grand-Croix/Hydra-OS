import type { ZoneControllerAgentDispatch, ZoneControllerAgentDispatchOptions } from '@hydrahost/plugin-sdk';

import type { DispatchOptions } from '@repo/agent-channel-server';

export interface AgentDispatchPort {
  dispatch(deviceId: string, operation: string, input: unknown, options?: DispatchOptions): Promise<unknown>;
}

export class PrefixedZctrlAgentDispatch implements ZoneControllerAgentDispatch {
  constructor(
    private readonly dispatcher: AgentDispatchPort,
    private readonly pluginId: string,
  ) {}

  async dispatch(
    deviceId: string,
    operation: string,
    input: unknown,
    options: ZoneControllerAgentDispatchOptions = {},
  ): Promise<unknown> {
    return this.dispatcher.dispatch(deviceId, `${this.pluginId}.${operation}`, input, {
      timeoutS: options.timeoutS ?? null,
      signal: options.signal,
    });
  }
}
