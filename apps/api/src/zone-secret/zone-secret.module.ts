import { Module, forwardRef } from '@nestjs/common';
import { RedisModule } from 'src/common/redis';
import { DeviceSecretCoreModule } from 'src/device-secret/device-secret-core.module';
import { PrismaModule } from 'src/prisma/prisma.module';
import { ZctrlModule } from 'src/zctrl/zctrl.module';
import { ZoneCryptoModule } from 'src/zone-crypto/zone-crypto.module';

import { ZoneSecretService } from './zone-secret.service';

@Module({
  imports: [PrismaModule, ZoneCryptoModule, DeviceSecretCoreModule, RedisModule, forwardRef(() => ZctrlModule)],
  providers: [ZoneSecretService],
  exports: [ZoneSecretService],
})
export class ZoneSecretModule {}
