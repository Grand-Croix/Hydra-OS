// The registry key keeps its shipped spelling: it is the cross-version ABI between a host and
// whatever SDK copy a plugin shipped with, so changing it would orphan live registrations.
export const ZONE_CONTROLLER_AGENT_DISPATCH = Symbol.for('@hydrahost/plugin-sdk/BRIDGE_AGENT_DISPATCH');

export interface ZoneControllerAgentDispatchOptions {
  timeoutS?: number;
  signal?: AbortSignal;
}

export interface ZoneControllerAgentDispatch {
  dispatch(
    deviceId: string,
    operation: string,
    input: unknown,
    options?: ZoneControllerAgentDispatchOptions,
  ): Promise<unknown>;
}

/** @deprecated Use `ZONE_CONTROLLER_AGENT_DISPATCH`. */
export const BRIDGE_AGENT_DISPATCH: typeof ZONE_CONTROLLER_AGENT_DISPATCH = ZONE_CONTROLLER_AGENT_DISPATCH;
/** @deprecated Use `ZoneControllerAgentDispatchOptions`. */
export type BridgeAgentDispatchOptions = ZoneControllerAgentDispatchOptions;
/** @deprecated Use `ZoneControllerAgentDispatch`. */
export type BridgeAgentDispatch = ZoneControllerAgentDispatch;
