// proves the scoped audit module that withPluginBackends gives a plugin resolves PLUGIN_AUDIT inside a plugin-shaped
// module through Nest and writes the plugin id, over global event log and request context stubs.
import { PLUGIN_AUDIT, type PluginAudit } from '@hydrahost/plugin-sdk';
import pluginsConfig from '@hydrahost/plugins-config';
import { Global, Inject, Injectable, Module, type DynamicModule, type Provider } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { RequestSource } from '@repo/database';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { ContextService } from '../../common/context/context.service';
import { EventLogService } from '../../event-log/event-log.service';
import type { EventLogWrite } from '../../event-log/event-log.types';

vi.hoisted(() => {
  process.env.HYDRAOS_PLUGIN_RADAR_GEOCODING_ENABLED = 'true';
  process.env.RADAR_SECRET_KEY = 'stub';
});

const writes: EventLogWrite[] = [];

const requestContext: Pick<ContextService, 'organizationId' | 'actorFields' | 'requestFields' | 'requestId' | 'isStaff'> =
  {
    organizationId: 'org-1',
    actorFields: () => ({
      actorType: RequestSource.UI,
      actorId: 'user-1',
      actorLabel: 'caller@example.com',
      apiKeyId: null,
      apiKeyLabel: null,
    }),
    requestFields: () => ({ method: 'POST', path: '/api/v1/plugins/probe', ipAddress: '10.0.0.1', userAgent: 'vitest' }),
    requestId: 'req-1',
    isStaff: false,
  };

@Global()
@Module({
  providers: [
    {
      provide: EventLogService,
      useValue: {
        record: async (write: EventLogWrite): Promise<void> => {
          writes.push(write);
        },
      },
    },
    { provide: ContextService, useValue: requestContext },
  ],
  exports: [EventLogService, ContextService],
})
class HostStubModule {}

@Injectable()
class AuditProbe {
  constructor(@Inject(PLUGIN_AUDIT) readonly audit: PluginAudit) {}
}

class ProbePluginModule {}

function dynamicModules(entries: DynamicModule['imports']): DynamicModule[] {
  return (entries ?? []).filter(
    (entry): entry is DynamicModule => typeof entry === 'object' && entry !== null && 'module' in entry,
  );
}

function provides(providers: Provider[] | undefined, token: unknown): boolean {
  return (providers ?? []).some(
    (provider) =>
      typeof provider === 'object' && provider !== null && 'provide' in provider && provider.provide === token,
  );
}

describe('AppModule scoped audit module', () => {
  const savedEnv = { ...process.env };
  let pluginId: string;
  let pluginImports: DynamicModule[];

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL ??= 'postgresql://stub:stub@localhost:5432/stub';
    process.env.REDIS_URL = 'redis://localhost:6379';
    for (const k of ['BASE_URL', 'S3_ENDPOINT_URL']) process.env[k] ??= 'http://localhost';
    for (const k of ['HH_ENV', 'BROKKR_HUB_PRIVATE_KEY', 'S3_ACCESS_KEY_ID', 'S3_BUCKET', 'S3_SECRET_ACCESS_KEY']) {
      process.env[k] ??= 'stub';
    }
    for (const k of ['BETTER_AUTH_SECRET', 'DEVICE_TOKEN_PEPPER']) process.env[k] ??= 'stub';
    const { AppModule } = await import('../../app.module');
    pluginId = pluginsConfig.find((entry) => entry.enabled && entry.plugin.backendModule !== undefined)?.plugin.id ?? '';
    const collector = Symbol.for(`@hydrahost/plugin-host/CONTRACT_COLLECTOR/${pluginId}`);
    const pluginModule = dynamicModules((await AppModule.withPluginBackends()).imports).find((candidate) =>
      provides(candidate.providers, collector),
    );
    pluginImports = dynamicModules(pluginModule?.imports);
  }, 60_000);

  afterAll(() => {
    process.env = savedEnv;
  });

  it('resolves PLUGIN_AUDIT in a plugin module and records a row that carries the plugin id', async () => {
    const scopedAudit = pluginImports.filter((candidate) => provides(candidate.providers, PLUGIN_AUDIT));
    expect(pluginId).not.toBe('');
    expect(scopedAudit).toHaveLength(1);
    const pluginModule: DynamicModule = { module: ProbePluginModule, imports: scopedAudit, providers: [AuditProbe] };
    const moduleRef = await Test.createTestingModule({ imports: [HostStubModule, pluginModule] }).compile();

    await moduleRef
      .select(pluginModule)
      .get(AuditProbe, { strict: true })
      .audit.record({ action: 'servers.decommission', target: { type: 'device', id: 'd-1' } });
    await moduleRef.close();

    expect(writes).toMatchObject([
      {
        organizationId: 'org-1',
        resource: `plugin.${pluginId}`,
        actionKey: `plugin.${pluginId}.servers.decommission`,
        actorId: 'user-1',
        targetId: 'd-1',
        requestId: 'req-1',
        path: '/api/v1/plugins/probe',
        metadata: { pluginId, isStaff: false },
      },
    ]);
  });
});
