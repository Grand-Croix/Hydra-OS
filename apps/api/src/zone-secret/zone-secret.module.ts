import { Module, forwardRef } from '@nestjs/common';
import { BrokkrBridgeModule } from 'src/brokkr-bridge/brokkr-bridge.module';
import { RedisModule } from 'src/common/redis';
import { DeviceSecretCoreModule } from 'src/device-secret/device-secret-core.module';
import { PrismaModule } from 'src/prisma/prisma.module';
import { ZoneCryptoModule } from 'src/zone-crypto/zone-crypto.module';

import { ZoneSecretService } from './zone-secret.service';

@Module({
  imports: [PrismaModule, ZoneCryptoModule, DeviceSecretCoreModule, RedisModule, forwardRef(() => BrokkrBridgeModule)],
  providers: [ZoneSecretService],
  exports: [ZoneSecretService],
})
export class ZoneSecretModule {}
