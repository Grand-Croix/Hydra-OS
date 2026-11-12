import { assertSandboxEnvSafe, envTemplateStaticKeys, SANDBOX_REFUSED_KEYS } from '@repo/utils';
import { describe, expect, it } from 'vitest';
import { expectCarriesAllReleaseKeys, hasTemplate, readTemplateIfPresent } from './env-template-test-helpers';

describe.skipIf(!hasTemplate('sandbox.env.tpl'))('nomad/sandbox.env.tpl', () => {
  const template = readTemplateIfPresent('sandbox.env.tpl');
  const env = envTemplateStaticKeys(template);

  it('turns the mode on', () => {
    expect(env.BROKKR_SANDBOX).toBe('true');
  });

  it('leaves every refused key empty', () => {
    for (const key of SANDBOX_REFUSED_KEYS) {
      expect(env[key] ?? '', key).toBe('');
    }
  });

  it('passes the boot gate once the instance secrets are rendered', () => {
    const rendered = {
      ...env,
      DATABASE_URL: 'postgresql://u:p@db.example:5432/x',
      REDIS_URL: 'redis://127.0.0.1:6379',
    };
    expect(() => assertSandboxEnvSafe(rendered)).not.toThrow();
  });

  it('carries every key of brokkr.env.tpl', () => {
    expectCarriesAllReleaseKeys(template);
  });

  it('points the datastores at the allocation and the admin at the local hub', () => {
    expect(env.REDIS_URL).toBe('redis://127.0.0.1:6379');
    expect(env.HUB_API_URL).toBe('http://127.0.0.1:3000');
    expect(env.DATABASE_URL).toBe('postgresql://boss@127.0.0.1:5432/boss');
    expect(template).toMatch(/^SEED_PASSWORD=\{\{ .*NOMAD_ALLOC_ID.*\}\}$/m);
    expect(template).toMatch(/^HUB_OPERATOR_API_KEY=brk_\{\{ .*NOMAD_ALLOC_ID.*\}\}$/m);
    expect(template).not.toContain('{{ with secret');
    expect(template).not.toContain('etc/data/boss/');
    expect(template).not.toContain('etc/data/brokkr/');
  });
});
