// Process-wide logger port for the channel mechanism; host apps install their structured logger at bootstrap.

export interface AgentChannelLogContext {
  jobId?: string;
  appClassName?: string;
  appName?: string;
  deviceId?: string;
  traceId?: string;
  spanId?: string;
}

export interface AgentChannelLogger {
  debug(msg: string, ctx?: AgentChannelLogContext): void | Promise<void>;
  info(msg: string, ctx?: AgentChannelLogContext): void | Promise<void>;
  warning(msg: string, ctx?: AgentChannelLogContext): void | Promise<void>;
  error(msg: string, ctx?: AgentChannelLogContext): void | Promise<void>;
}

const consoleLogger: AgentChannelLogger = {
  // eslint-disable-next-line no-console -- fallback before the host app installs its logger
  debug: (msg) => console.debug(msg),
  info: (msg) => console.info(msg),
  warning: (msg) => console.warn(msg),
  error: (msg) => console.error(msg),
};

let current: AgentChannelLogger = consoleLogger;

export function setAgentChannelLogger(logger: AgentChannelLogger): void {
  current = logger;
}

export function resetAgentChannelLoggerForTests(): void {
  current = consoleLogger;
}

export function agentChannelLog(): AgentChannelLogger {
  return current;
}
