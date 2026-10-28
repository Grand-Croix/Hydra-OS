import { describe, expect, it } from 'vitest';
import {
  SANDBOX_REFUSED_KEYS,
  SANDBOX_REQUIRED_KEYS,
  assertSandboxEnvSafe,
  describeSandbox,
  hostOf,
  isSandbox,
  sandboxEnvIssues,
} from '../sandbox';

const sandboxBase = {
  BROKKR_SANDBOX: 'true',
  HH_ENV: 'prod',
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://sandbox:pw@pg-sandbox.aivencloud.com:5432/boss',
  REDIS_URL: 'redis://127.0.0.1:6379',
};

describe('isSandbox', () => {
  it('is off unless BROKKR_SANDBOX is exactly "true"', () => {
    expect(isSandbox({})).toBe(false);
    expect(isSandbox({ BROKKR_SANDBOX: 'TRUE' })).toBe(false);
    expect(isSandbox({ BROKKR_SANDBOX: '1' })).toBe(false);
    expect(isSandbox({ BROKKR_SANDBOX: 'true' })).toBe(true);
  });
});

describe('assertSandboxEnvSafe', () => {
  it('accepts a sandbox env with every integration empty', () => {
    const env = { ...sandboxBase, ...Object.fromEntries(SANDBOX_REFUSED_KEYS.map((key) => [key, ''])) };
    expect(() => assertSandboxEnvSafe(env)).not.toThrow();
    expect(sandboxEnvIssues(env)).toEqual([]);
  });

  it.each(SANDBOX_REFUSED_KEYS)('refuses %s when set', (key) => {
    expect(() => assertSandboxEnvSafe({ ...sandboxBase, [key]: 'live-value' })).toThrow(
      new RegExp(`${key}: live credential is set`),
    );
  });

  it.each(SANDBOX_REQUIRED_KEYS)('requires %s', (key) => {
    expect(() => assertSandboxEnvSafe({ ...sandboxBase, [key]: '' })).toThrow(
      new RegExp(`${key}: required in sandbox mode`),
    );
  });

  it('names every offending key in one message and no value', () => {
    const env = { ...sandboxBase, MAILGUN_API_KEY: 'key-1', NOMAD_TOKEN: 'tok-1', REDIS_URL: '' };
    let message = '';
    try {
      assertSandboxEnvSafe(env);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('MAILGUN_API_KEY');
    expect(message).toContain('NOMAD_TOKEN');
    expect(message).toContain('REDIS_URL');
    expect(message).not.toContain('key-1');
    expect(message).not.toContain('tok-1');
  });

  it('does not gate a non-sandbox env', () => {
    const env = { ...sandboxBase, BROKKR_SANDBOX: 'false', MAILGUN_API_KEY: 'key-1', DATABASE_URL: '' };
    expect(() => assertSandboxEnvSafe(env)).not.toThrow();
  });
});

describe('describeSandbox', () => {
  it('prints hosts only', () => {
    const lines = describeSandbox(sandboxBase);
    expect(lines[0]).toContain('SANDBOX MODE ACTIVE');
    expect(lines[1]).toContain('pg-sandbox.aivencloud.com:5432');
    expect(lines[1]).not.toContain('pw@');
    expect(describeSandbox({})).toEqual([]);
  });
});

describe('hostOf', () => {
  it('returns the host, or a placeholder for an empty or broken url', () => {
    expect(hostOf('https://user:pw@api.example.com:8443/v1')).toBe('api.example.com:8443');
    expect(hostOf('')).toBe('unset');
    expect(hostOf('not a url')).toBe('unparsable');
  });
});
