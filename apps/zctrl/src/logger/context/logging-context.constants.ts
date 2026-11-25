// Agent-log ingestion constants moved to the shared agent-channel package; re-exported for app consumers.
export {
  AGENT_LOG_DEFAULT_EMITTER,
  AGENT_LOG_LEVEL_TO_EMITTER,
  NIL_JOB_ID,
  REPORTLOGS_MAX_FIELDS_JSON_BYTES,
  REPORTLOGS_MAX_MESSAGE_BYTES,
  type AgentLogEmitter,
} from '@repo/agent-channel-server';

export const DEFAULT_LOG_SUPPRESS_JOB_ID_PREFIXES: readonly string[] = ['health-cron-', 'heartbeat-'];

export const ACCESS_LOG_QUIET_ROUTES: readonly string[] = ['/api/status', '/api/health'];

export const ACCESS_LOG_MONITORING_PREFIX = '/api/monitoring/';
