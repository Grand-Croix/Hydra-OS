import { envTemplateKeys, envTemplateStaticKeys } from '@repo/utils';
import { describe, expect, it } from 'vitest';
import { resolveAuthBypassPolicy } from '../local-simulation';
import { expectCarriesAllReleaseKeys, hasTemplate, readTemplateIfPresent } from './env-template-test-helpers';

describe.skipIf(!hasTemplate('preview.env.tpl'))('nomad/preview.env.tpl', () => {
  const template = readTemplateIfPresent('preview.env.tpl');
  const env = envTemplateStaticKeys(template);

  it('turns local_sim on without the sandbox mode', () => {
    expect(env.LOCAL_SIMULATION_ENABLED).toBe('true');
    expect(env.NODE_ENV).toBe('development');
    expect(envTemplateKeys(template).has('BROKKR_SANDBOX')).toBe(false);
  });

  it.each(['dev', 'stg'])('passes the bypass gate on %s', (hhEnv) => {
    const policy = resolveAuthBypassPolicy({ ...env, HH_ENV: hhEnv });
    expect(policy.enabled).toBe(true);
  });

  it('refuses the bypass on prod', () => {
    const policy = resolveAuthBypassPolicy({ ...env, HH_ENV: 'prod' });
    expect(policy.enabled).toBe(false);
  });

  it('carries every key of brokkr.env.tpl', () => {
    expectCarriesAllReleaseKeys(template);
  });

  it('points the datastores at the allocation and reads no Vault secret', () => {
    expect(env.REDIS_URL).toBe('redis://127.0.0.1:6379');
    expect(env.HUB_API_URL).toBe('http://127.0.0.1:3000');
    expect(env.DATABASE_URL).toBe('postgresql://boss@127.0.0.1:5432/boss');
    expect(env.CLICKHOUSE_HOST).toBe('localhost');
    expect(env.OPENMETER_WEBHOOK_SECRET).toMatch(/^whsec_[A-Za-z0-9+/=]+$/);
    expect(template).toMatch(/^BETTER_AUTH_SECRET=\{\{ .*NOMAD_ALLOC_ID.*\}\}$/m);
    expect(template).toMatch(/^DEVICE_TOKEN_PEPPER=\{\{ .*NOMAD_ALLOC_ID.*\}\}$/m);
    expect(template).not.toContain('{{ with secret');
    expect(template).not.toContain('etc/data/boss/');
    expect(template).not.toContain('etc/data/brokkr/');
  });
});
