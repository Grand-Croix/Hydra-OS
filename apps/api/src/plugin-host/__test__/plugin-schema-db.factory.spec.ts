// proves the factory builds one pinned client per schema from DATABASE_URL and the pool-size knob, fails
// bootstrap when the connection does not report the pinned search_path, and disconnects every client at shutdown.
import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PluginSchemaDbFactory } from '../plugin-schema-db.factory';

const state = vi.hoisted(() => {
  const searchPath = { value: 'plugin_hello_world' };
  const clients: { $queryRaw: ReturnType<typeof vi.fn>; $disconnect: ReturnType<typeof vi.fn> }[] = [];
  const adapters: unknown[] = [];
  return { searchPath, clients, adapters };
});

vi.mock('@prisma/adapter-pg', () => ({
  PrismaPg: class {
    constructor(config: unknown) {
      state.adapters.push(config);
    }
  },
}));

vi.mock('@repo/database', () => ({
  PrismaClient: class {
    constructor() {
      const client = {
        $queryRaw: vi.fn().mockImplementation(async () => [{ search_path: state.searchPath.value }]),
        $disconnect: vi.fn().mockResolvedValue(undefined),
      };
      state.clients.push(client);
      return client;
    }
  },
}));

const POOLER_MESSAGE =
  'Plugin "hello-world" needs search_path "plugin_hello_world", but the connection reports "public". A pooler in transaction mode drops the startup option. Point DATABASE_URL at Postgres directly, or use session mode.';

function factory(env: Record<string, string> = {}): PluginSchemaDbFactory {
  return new PluginSchemaDbFactory(new ConfigService({ DATABASE_URL: 'postgresql://hub@db:5432/hydraos', ...env }));
}

describe('PluginSchemaDbFactory', () => {
  afterEach(() => {
    state.searchPath.value = 'plugin_hello_world';
    state.clients.length = 0;
    state.adapters.length = 0;
  });

  it('fails bootstrap with the pooler message when the pin did not hold', async () => {
    state.searchPath.value = 'public';
    const sut = factory();
    sut.clientFor('hello-world', 'plugin_hello_world');
    await expect(sut.onApplicationBootstrap()).rejects.toThrow(POOLER_MESSAGE);
  });

  it('passes bootstrap when every connection reports its pinned schema', async () => {
    const sut = factory();
    sut.clientFor('hello-world', 'plugin_hello_world');
    await expect(sut.onApplicationBootstrap()).resolves.toBeUndefined();
    expect(state.clients[0]?.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('wraps a failed pin query in the same message', async () => {
    const sut = factory();
    sut.clientFor('hello-world', 'plugin_hello_world');
    state.clients[0]?.$queryRaw.mockRejectedValueOnce(new Error('unsupported startup parameter'));
    await expect(sut.onApplicationBootstrap()).rejects.toThrow(
      'Plugin "hello-world" needs search_path "plugin_hello_world", but the connection reports "unsupported startup parameter".',
    );
  });

  it('reuses one client per schema', () => {
    const sut = factory();
    const first = sut.clientFor('hello-world', 'plugin_hello_world');
    const second = sut.clientFor('hello-world', 'plugin_hello_world');
    const other = sut.clientFor('nomad', 'plugin_nomad');
    expect(second).toBe(first);
    expect(other).not.toBe(first);
    expect(state.clients).toHaveLength(2);
  });

  it('reads the pool size from HYDRAOS_PLUGIN_SCHEMA_DB_POOL_MAX with a default of 2', () => {
    factory().clientFor('hello-world', 'plugin_hello_world');
    factory({ HYDRAOS_PLUGIN_SCHEMA_DB_POOL_MAX: '5' }).clientFor('hello-world', 'plugin_hello_world');
    factory({ HYDRAOS_PLUGIN_SCHEMA_DB_POOL_MAX: 'many' }).clientFor('hello-world', 'plugin_hello_world');
    expect(state.adapters).toEqual([
      { connectionString: 'postgresql://hub@db:5432/hydraos', options: '-c search_path=plugin_hello_world', max: 2 },
      { connectionString: 'postgresql://hub@db:5432/hydraos', options: '-c search_path=plugin_hello_world', max: 5 },
      { connectionString: 'postgresql://hub@db:5432/hydraos', options: '-c search_path=plugin_hello_world', max: 2 },
    ]);
  });

  it('disconnects every client at shutdown', async () => {
    const sut = factory();
    sut.clientFor('hello-world', 'plugin_hello_world');
    sut.clientFor('nomad', 'plugin_nomad');
    await sut.onApplicationShutdown();
    expect(state.clients.map((client) => client.$disconnect.mock.calls.length)).toEqual([1, 1]);
  });
});
