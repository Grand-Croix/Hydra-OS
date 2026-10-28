import { Module, type Provider } from '@nestjs/common';

import { JobIdModule } from '../common/job-id.module.js';
import { RedisService } from '../common/redis/redis.service.js';
import { getPlanReader } from '../saga-framework/plan-manager-holder.js';
import {
  buildDiscoveryFetchRecorder,
  buildDiscoveryIsoRecorder,
  DISCOVERY_FETCH_RECORDER,
  DISCOVERY_ISO_RECORDER,
  type DiscoveryFetchRecorder,
  type DiscoveryIsoRecorder,
} from './boot-fetch.recorders.js';
import { DiscoveryFileService } from './discovery-file.service.js';
import { DiscoveryController } from './discovery.controller.js';

// redis is optional so the module still compiles without RedisModule (its own e2e suite); the markers are then not written
const fetchRecorderProvider: Provider = {
  provide: DISCOVERY_FETCH_RECORDER,
  useFactory: (redis?: RedisService): DiscoveryFetchRecorder | undefined =>
    redis === undefined ? undefined : buildDiscoveryFetchRecorder(redis),
  inject: [{ token: RedisService, optional: true }],
};

const isoRecorderProvider: Provider = {
  provide: DISCOVERY_ISO_RECORDER,
  useFactory: (redis?: RedisService): DiscoveryIsoRecorder | undefined =>
    redis === undefined ? undefined : buildDiscoveryIsoRecorder(redis, getPlanReader),
  inject: [{ token: RedisService, optional: true }],
};

@Module({
  imports: [JobIdModule],
  controllers: [DiscoveryController],
  providers: [DiscoveryFileService, fetchRecorderProvider, isoRecorderProvider],
})
export class DiscoveryModule {}
