export const REPORTLOGS_MAX_MESSAGE_BYTES = 8 * 1024;
export const REPORTLOGS_MAX_FIELDS_JSON_BYTES = 64 * 1024;

export type AgentLogEmitter = 'log_debug' | 'log_info' | 'log_warning' | 'log_error';

export const AGENT_LOG_DEFAULT_EMITTER: AgentLogEmitter = 'log_info';

export const AGENT_LOG_LEVEL_TO_EMITTER: Record<string, AgentLogEmitter> = {
  trace: 'log_debug',
  debug: 'log_debug',
  info: 'log_info',
  warn: 'log_warning',
  warning: 'log_warning',
  error: 'log_error',
};
