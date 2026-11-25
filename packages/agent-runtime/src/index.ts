export {
  GrpcConnectionManager,
  refreshHostsFile,
  type GrpcConnectionManagerOptions,
  type LiveClientProvider,
} from './connection/grpc-manager';
export { LogShipper, type LogShipperOptions } from './connection/log-shipper';
export { createResultOutbox, type ResultOutbox, type ResultOutboxOptions } from './connection/result-outbox';
export {
  DEFAULT_RPC_DEADLINE_MS,
  createResultReporter,
  type ReportOptions,
  type ResultReporter,
  type ResultReporterOptions,
} from './connection/result-reporter';
export {
  runSession,
  type HostsEntryView,
  type RegistrationFacts,
  type SessionCallbacks,
  type SessionResult,
  type SessionRuntime,
} from './connection/session';
export { createTraceSender } from './connection/trace-shipper';
export { dispatch, type DispatchOptions, type SendFn } from './dispatch/dispatcher';
export { CodedOperationError } from './dispatch/operation-error';
export {
  createOperationRegistry,
  type Handler,
  type HandlerContext,
  type IntermediateMessage,
  type OperationCatalog,
  type OperationRegistry,
  type OperationSchema,
  type Registration,
  type RegistrationLookup,
} from './dispatch/registry';
export * from './exec';
export * from './fs-utils';
export {
  AGENT_TELEMETRY_SHUTDOWN_TIMEOUT_MS,
  extractDispatchContext,
  initAgentTelemetry,
  shutdownAgentTelemetry,
  type AgentTelemetryOptions,
} from './telemetry/init';
export { RelaySpanExporter, type TraceSender } from './telemetry/relay-exporter';
