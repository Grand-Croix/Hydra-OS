import { setAgentChannelLogger, type AgentChannelLogContext } from '@repo/agent-channel-server';

import { logDebug, logError, logInfo, logWarning, type LogOptions } from '../core/logging/bridge-logger';

// Routes the shared agent-channel package's logs into the bridge's synchronous terminal logger,
// so fatal-path diagnostics are flushed before process.exit(1).
export function wireAgentChannelLogger(): void {
  const forward =
    (emit: (message: string, opts?: LogOptions) => void) =>
    (message: string, ctx?: AgentChannelLogContext): void =>
      emit(message, {
        jobId: ctx?.jobId,
        appClassName: ctx?.appClassName,
        appName: ctx?.appName,
      });
  setAgentChannelLogger({
    debug: forward(logDebug),
    info: forward(logInfo),
    warning: forward(logWarning),
    error: forward(logError),
  });
}
