import { provideContract } from '@hydrahost/plugin-sdk';
import { Module } from '@nestjs/common';

import { NetrisClient } from './netris-client';
import { NetrisClusterProvider } from './netris-cluster.provider';
import { NetrisDeviceService } from './netris-device.service';
import { NetrisVpcService } from './netris-vpc.service';

@Module({
  providers: [
    NetrisClient,
    NetrisVpcService,
    NetrisDeviceService,
    NetrisClusterProvider,
    provideContract('hydraos/sdn-provider/v1', NetrisClusterProvider),
  ],
})
export class NetrisModule {}
