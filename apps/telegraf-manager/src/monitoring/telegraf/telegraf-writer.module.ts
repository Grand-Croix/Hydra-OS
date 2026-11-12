import type { OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { Controller, Get, Injectable, Module, Req, Res } from '@nestjs/common';
import { getErrorMessage } from '@repo/utils';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { BridgeProxyClient, undiciTransport } from '../../bridge/bridge-proxy.client';
import { loadTelegrafManagerConfig } from '../../config/telegraf-manager.config';
import { logWarning } from '../../logger';

import { SnmpSecretStore } from './snmp-secret-store';
import { TargetRegistry } from './target-registry';
import { TargetsModule } from './targets.module';
import { buildWriterConfig, withZoneConfig } from './telegraf-config';
import { TelegrafConfigWriterService } from './telegraf-config-writer.service';

const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

// the manager listens on loopback and nothing proxies to it, so a direct local caller is telegraf
export function isDirectLocalCaller(req: Pick<FastifyRequest, 'socket' | 'headers'>): boolean {
  return LOOPBACK_ADDRESSES.has(req.socket.remoteAddress ?? '') && req.headers['x-forwarded-for'] === undefined;
}

@Injectable()
class TelegrafWriterRuntime implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly writer: TelegrafConfigWriterService;

  constructor(registry: TargetRegistry, secrets: SnmpSecretStore) {
    const base = buildWriterConfig();
    // passphrases are fetched before each render so readiness and revision match the rendered file
    const fetchDevices = async () => {
      const devices = registry.listMonitored();
      await secrets.refresh(devices);
      return devices;
    };
    this.writer = new TelegrafConfigWriterService(fetchDevices, {
      ...base,
      resolveRenderConfig: () => ({
        ...withZoneConfig(base.renderConfig, registry.zoneConfig()),
        snmp_v3_ready: secrets.readyDeviceIds(),
        snmp_secrets_revision: secrets.revision(),
      }),
      isReady: () => registry.isPrimed(),
    });
  }

  onApplicationBootstrap(): void {
    // Fire-and-forget the render loop; never await it or AppModule boot would hang for its lifetime.
    void this.writer.start().catch((error) => logWarning(`telegraf writer loop crashed: ${getErrorMessage(error)}`));
  }

  async onApplicationShutdown(): Promise<void> {
    await this.writer.stop();
  }
}

// telegraf's [[secretstores.http]] reads this when it loads owned.conf; plaintext, so loopback only
@Controller()
class SnmpSecretsController {
  constructor(private readonly secrets: SnmpSecretStore) {}

  @Get('api/telegraf/secrets')
  async secretsForTelegraf(@Req() req: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    if (!isDirectLocalCaller(req)) {
      await reply.status(403).send({ error: 'loopback only' });
      return;
    }
    await reply.status(200).send(this.secrets.secrets());
  }
}

@Module({
  imports: [TargetsModule],
  controllers: [SnmpSecretsController],
  providers: [
    TelegrafWriterRuntime,
    {
      provide: SnmpSecretStore,
      useFactory: () => {
        const { bridgeApiUrl, credentialsToken } = loadTelegrafManagerConfig();
        return new SnmpSecretStore(new BridgeProxyClient(undiciTransport(bridgeApiUrl, credentialsToken)));
      },
    },
  ],
})
export class TelegrafWriterModule {}
