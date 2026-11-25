import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeStackModule {}

describe('AppModule stacks gate (STACKS_ENABLED)', () => {
  const savedEnv = { ...process.env };
  const touched = vi.fn();

  beforeAll(() => {
    process.env.NODE_ENV = 'test';
    const urlKeys = ['DATABASE_URL', 'REDIS_URL', 'BASE_URL', 'S3_ENDPOINT_URL'];
    const plainKeys = [
      'HH_ENV',
      'HYDRAOS_HUB_PRIVATE_KEY',
      'S3_ACCESS_KEY_ID',
      'S3_BUCKET',
      'S3_SECRET_ACCESS_KEY',
      'BETTER_AUTH_SECRET',
      'DEVICE_TOKEN_PEPPER',
    ];
    for (const k of urlKeys) {
      process.env[k] ??= k === 'DATABASE_URL' ? 'postgresql://stub:stub@localhost:5432/stub' : 'http://localhost';
    }
    process.env.REDIS_URL = 'redis://localhost:6379';
    for (const k of plainKeys) process.env[k] ??= 'stub';
  });

  afterAll(() => {
    process.env = savedEnv;
    vi.doUnmock('../stack/stack.module');
  });

  beforeEach(() => {
    touched.mockClear();
    vi.resetModules();
    vi.doMock('../stack/stack.module', () => {
      touched();
      return { StackModule: FakeStackModule };
    });
  });

  async function stackImports(): Promise<unknown[]> {
    const { AppModule } = await import('../app.module');
    const dynamicModule = await AppModule.withPluginBackends();
    return (dynamicModule.imports ?? []).filter(
      (entry) => typeof entry === 'object' && entry !== null && 'module' in entry && entry.module === FakeStackModule,
    );
  }

  it('never loads the stack module when the flag is unset', async () => {
    delete process.env.STACKS_ENABLED;
    expect(await stackImports()).toHaveLength(0);
    expect(touched).not.toHaveBeenCalled();
  }, 60_000);

  it('never loads the stack module when the flag is any value other than "true"', async () => {
    process.env.STACKS_ENABLED = '1';
    expect(await stackImports()).toHaveLength(0);
    expect(touched).not.toHaveBeenCalled();
  }, 60_000);

  it('loads the stack module exactly once when STACKS_ENABLED is "true"', async () => {
    process.env.STACKS_ENABLED = 'true';
    expect(await stackImports()).toHaveLength(1);
    expect(touched).toHaveBeenCalledTimes(1);
  }, 60_000);

  it('keeps app.module free of static stack imports so the flag-off hub never evaluates stack code', () => {
    const source = readFileSync(join(__dirname, '..', 'app.module.ts'), 'utf8');
    expect(source).not.toMatch(/from '\.\/stack\//);
  });
});
