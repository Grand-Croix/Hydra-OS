import { describe, expect, expectTypeOf, it } from 'vitest';

import { AgentConfig } from '@repo/agent-channel-client/config';

import {
  AGENT_LOG_LEVELS,
  type AgentLogLevel,
  assertAgentLogLevel,
  LOG_LEVELS,
  normalizeAgentLogLevel,
  NUMERIC_LEVELS,
  resolveLogLevel,
} from '../log-levels';

describe('LOG_LEVELS', () => {
  it('uses the canonical integer values', () => {
    expect(LOG_LEVELS).toEqual({
      DEBUG: 10,
      INFO: 20,
      WARNING: 30,
      ERROR: 40,
    });
  });
});

describe('NUMERIC_LEVELS', () => {
  it('maps lowercase level names to the same integers as LOG_LEVELS', () => {
    expect(NUMERIC_LEVELS).toEqual({
      debug: 10,
      info: 20,
      warning: 30,
      error: 40,
    });
  });
});

describe('resolveLogLevel', () => {
  it('honors LOG_LEVEL=debug', () => {
    expect(resolveLogLevel({ LOG_LEVEL: 'debug' })).toBe('debug');
  });

  it('honors LOG_LEVEL=warning', () => {
    expect(resolveLogLevel({ LOG_LEVEL: 'warning' })).toBe('warning');
  });

  it('maps the warn alias to warning', () => {
    expect(resolveLogLevel({ LOG_LEVEL: 'warn' })).toBe('warning');
  });

  it('honors LOG_LEVEL=error', () => {
    expect(resolveLogLevel({ LOG_LEVEL: 'error' })).toBe('error');
  });

  it('normalizes case and whitespace', () => {
    expect(resolveLogLevel({ LOG_LEVEL: ' DEBUG ' })).toBe('debug');
  });

  it('returns info on unknown level', () => {
    expect(resolveLogLevel({ LOG_LEVEL: 'verbose' })).toBe('info');
  });

  it('returns info when LOG_LEVEL is unset', () => {
    expect(resolveLogLevel({})).toBe('info');
  });

  it('returns info when LOG_LEVEL is empty', () => {
    expect(resolveLogLevel({ LOG_LEVEL: '' })).toBe('info');
  });
});

describe('normalizeAgentLogLevel', () => {
  it.each([
    ['trace', 'trace'],
    ['TRACE', 'trace'],
    ['debug', 'debug'],
    ['info', 'info'],
    ['warn', 'warn'],
    ['WARN', 'warn'],
    ['warning', 'warn'],
    ['WARNING', 'warn'],
    ['error', 'error'],
    [' Debug ', 'debug'],
    ['verbose', 'verbose'],
    ['', ''],
  ])('%j -> %j', (raw, expected) => {
    expect(normalizeAgentLogLevel(raw)).toBe(expected);
  });
});

describe('AGENT_LOG_LEVELS', () => {
  it('matches the log levels the agent config schema accepts', () => {
    const agentLogLevel = AgentConfig.shape.agent.removeDefault().shape.log_level.removeDefault();

    expect(AGENT_LOG_LEVELS).toEqual(agentLogLevel.options);
    expectTypeOf<AgentLogLevel>().toEqualTypeOf<AgentConfig['agent']['log_level']>();
  });
});

describe('assertAgentLogLevel', () => {
  it.each(['trace', 'debug', 'info', 'warn', 'error'])('accepts %j', (level) => {
    expect(assertAgentLogLevel(level)).toBe(level);
  });

  it.each(['warning', 'verbose', '', 'INFO', undefined, null, 1])('rejects %j', (value) => {
    expect(() => assertAgentLogLevel(value)).toThrow(/has no agent equivalent/);
  });
});
