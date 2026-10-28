import { agentChannelLog, resetAgentChannelLoggerForTests } from '@repo/agent-channel-server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { logDebug, logError, logInfo, logWarning } from '../../core/logging/bridge-logger';
import { wireAgentChannelLogger } from '../agent-channel-logging';

vi.mock('../../core/logging/bridge-logger', () => ({
  logDebug: vi.fn(),
  logInfo: vi.fn(),
  logWarning: vi.fn(),
  logError: vi.fn(),
}));

describe('wireAgentChannelLogger', () => {
  afterEach(() => {
    resetAgentChannelLoggerForTests();
    vi.clearAllMocks();
  });

  it('forwards every level synchronously (returns undefined, not a promise)', () => {
    wireAgentChannelLogger();
    const logger = agentChannelLog();

    expect(logger.debug('d')).toBeUndefined();
    expect(logger.info('i')).toBeUndefined();
    expect(logger.warning('w')).toBeUndefined();
    expect(logger.error('e')).toBeUndefined();

    // Synchronous: the terminal logger was invoked before any microtask could run.
    expect(logDebug).toHaveBeenCalledTimes(1);
    expect(logInfo).toHaveBeenCalledTimes(1);
    expect(logWarning).toHaveBeenCalledTimes(1);
    expect(logError).toHaveBeenCalledTimes(1);
  });

  it('maps jobId/appClassName/appName onto the terminal logger options', () => {
    wireAgentChannelLogger();

    agentChannelLog().error('FATAL: bind failed', {
      jobId: 'job-1',
      appClassName: 'grpc-server',
      appName: 'bridge-api',
      deviceId: 'dev-1',
    });

    expect(logError).toHaveBeenCalledWith('FATAL: bind failed', {
      jobId: 'job-1',
      appClassName: 'grpc-server',
      appName: 'bridge-api',
    });
  });

});
