export type LogLevel = 'debug' | 'info' | 'warning' | 'error';

export const LOG_LEVELS: Record<'DEBUG' | 'INFO' | 'WARNING' | 'ERROR', number> = {
  DEBUG: 10,
  INFO: 20,
  WARNING: 30,
  ERROR: 40,
};

export const NUMERIC_LEVELS: Record<LogLevel, number> = {
  debug: LOG_LEVELS.DEBUG,
  info: LOG_LEVELS.INFO,
  warning: LOG_LEVELS.WARNING,
  error: LOG_LEVELS.ERROR,
};

const LOG_LEVEL_ALIAS_MAP: Record<string, LogLevel> = {
  debug: 'debug',
  info: 'info',
  warning: 'warning',
  warn: 'warning',
  error: 'error',
};

export function resolveLogLevel(env: NodeJS.ProcessEnv = process.env): LogLevel {
  const raw = env.LOG_LEVEL?.trim().toLowerCase();
  if (!raw) return 'info';
  return LOG_LEVEL_ALIAS_MAP[raw] ?? 'info';
}

export const AGENT_LOG_LEVELS = ['trace', 'debug', 'info', 'warn', 'error'] as const;

export type AgentLogLevel = (typeof AGENT_LOG_LEVELS)[number];

const AGENT_LOG_LEVEL: Record<LogLevel, AgentLogLevel> = {
  debug: 'debug',
  info: 'info',
  warning: 'warn',
  error: 'error',
};

function isAgentLogLevel(value: unknown): value is AgentLogLevel {
  return AGENT_LOG_LEVELS.some((level) => level === value);
}

// Unknown values pass through unchanged so that rendering agent.yaml can reject them.
export function normalizeAgentLogLevel(raw: string): string {
  const key = raw.trim().toLowerCase();
  // The agent has a trace level; the zone controller's own logger does not.
  if (key === 'trace') return 'trace';
  const level = LOG_LEVEL_ALIAS_MAP[key];
  return level === undefined ? key : AGENT_LOG_LEVEL[level];
}

export function assertAgentLogLevel(value: unknown): AgentLogLevel {
  if (isAgentLogLevel(value)) return value;
  throw new Error(
    `LOG_LEVEL ${JSON.stringify(value)} has no agent equivalent; use trace, debug, info, warn, warning or error`,
  );
}
