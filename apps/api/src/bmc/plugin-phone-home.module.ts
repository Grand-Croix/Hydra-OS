import { PLUGIN_PHONE_HOME_PROCESSING } from '@hydrahost/plugin-sdk';
import { Global, Module } from '@nestjs/common';

import { DeviceTokensModule } from '../device-tokens/device-tokens.module';
import { BmcModule } from './bmc.module';
import { HostPluginPhoneHomeProcessing } from './host-plugin-phone-home-processing';

@Global()
@Module({
  imports: [BmcModule, DeviceTokensModule],
  providers: [
    HostPluginPhoneHomeProcessing,
    { provide: PLUGIN_PHONE_HOME_PROCESSING, useExisting: HostPluginPhoneHomeProcessing },
  ],
  exports: [PLUGIN_PHONE_HOME_PROCESSING],
})
export class PluginPhoneHomeModule {}
