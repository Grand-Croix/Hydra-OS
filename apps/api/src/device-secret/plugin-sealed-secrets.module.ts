import { PLUGIN_SEALED_SECRETS } from '@hydrahost/plugin-sdk';
import { Global, Module } from '@nestjs/common';

import { ZoneSecretModule } from 'src/zone-secret/zone-secret.module';

import { DeviceSecretModule } from './device-secret.module';
import { HostPluginSealedSecrets } from './host-plugin-sealed-secrets';

@Global()
@Module({
  imports: [DeviceSecretModule, ZoneSecretModule],
  providers: [HostPluginSealedSecrets, { provide: PLUGIN_SEALED_SECRETS, useExisting: HostPluginSealedSecrets }],
  exports: [PLUGIN_SEALED_SECRETS],
})
export class PluginSealedSecretsModule {}
