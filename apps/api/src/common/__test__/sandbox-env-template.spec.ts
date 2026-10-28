import { assertSandboxEnvSafe, SANDBOX_REFUSED_KEYS } from '@repo/utils';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const nomadDir = resolve(__dirname, '../../../../../nomad');
const readTemplate = (name: string) => readFileSync(resolve(nomadDir, name), 'utf8');

function staticKeys(template: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of template.split('\n')) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (match && !match[2].includes('{{')) env[match[1]] = match[2];
  }
  return env;
}

function allKeys(template: string): Set<string> {
  return new Set([...template.matchAll(/^([A-Z0-9_]+)=/gm)].map((match) => match[1]));
}

describe.skipIf(!existsSync(resolve(nomadDir, 'sandbox.env.tpl')))('nomad/sandbox.env.tpl', () => {
  const template = readTemplate('sandbox.env.tpl');
  const env = staticKeys(template);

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
    const release = allKeys(readTemplate('brokkr.env.tpl'));
    const sandbox = allKeys(template);
    for (const key of release) {
      expect(sandbox.has(key), key).toBe(true);
    }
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
