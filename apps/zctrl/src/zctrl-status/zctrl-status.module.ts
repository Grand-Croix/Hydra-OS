import { Module, type Provider } from '@nestjs/common';

import { RedisService } from '../common/redis/redis.service.js';
import { SnmpModule } from '../snmp/snmp.module.js';

import { HealthController } from './health.controller.js';
import { buildLiveContactRecorder, LIVE_CONTACT_RECORDER, type LiveContactRecorder } from './live-contact.recorder.js';
import { ZctrlStatusController } from './zctrl-status.controller.js';

// redis is optional here for the same reason HealthController takes it optionally: the module compiles without RedisModule
const liveContactRecorderProvider: Provider = {
  provide: LIVE_CONTACT_RECORDER,
  useFactory: (redis?: RedisService): LiveContactRecorder | undefined =>
    redis === undefined ? undefined : buildLiveContactRecorder(redis),
  inject: [{ token: RedisService, optional: true }],
};

@Module({
  imports: [SnmpModule],
  controllers: [ZctrlStatusController, HealthController],
  providers: [liveContactRecorderProvider],
})
export class ZctrlStatusModule {}
