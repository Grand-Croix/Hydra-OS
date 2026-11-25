// Proves the greetings read goes through the schema-pinned client, with a stubbed $queryRaw.
import 'reflect-metadata';

import { PLUGIN_SCHEMA_DB } from '@hydrahost/plugin-sdk';
import { SELF_DECLARED_DEPS_METADATA } from '@nestjs/common/constants';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { HelloWorldService } from '../hello-world.service';

const SelfDeclaredDeps = z.array(z.object({ index: z.number(), param: z.unknown() }));

describe('HelloWorldService', () => {
  it('reads greetings through the schema client and applies the prefix', async () => {
    const createdAt = new Date('2026-01-01T00:00:00Z');
    const db = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: '6f1d2c0e-4b7a-4c1d-9e2f-0a1b2c3d4e5f', message: 'hi', createdAt }]),
      $executeRaw: vi.fn(),
    };
    const service = new HelloWorldService(db, { messagePrefix: '> ' });

    await expect(service.listGreetings()).resolves.toEqual([
      { id: '6f1d2c0e-4b7a-4c1d-9e2f-0a1b2c3d4e5f', message: '> hi', createdAt },
    ]);
    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
    expect(db.$queryRaw.mock.calls[0]?.[0].join('')).toContain('FROM greetings');
  });

  it('does not inject the full prisma client', () => {
    const deps = SelfDeclaredDeps.parse(Reflect.getMetadata(SELF_DECLARED_DEPS_METADATA, HelloWorldService));
    expect(deps.find((dep) => dep.index === 0)?.param).toBe(PLUGIN_SCHEMA_DB);
  });
});
