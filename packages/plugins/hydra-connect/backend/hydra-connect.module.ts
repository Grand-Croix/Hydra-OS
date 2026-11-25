import { Module } from '@nestjs/common';

import { CommandPollerService } from './command-poller.service';
import { ConnectClient } from './connect.client';
import { ConnectorService } from './connector.service';
import { HeartbeatCron } from './heartbeat.cron';
import { InstanceRepository } from './instance.repository';
import { StatusController } from './status.controller';
import { StatusService } from './status.service';
import { UsageEventSender } from './usage-event.sender';
import { UsageNoticeRepository } from './usage-notice.repository';

@Module({
  controllers: [StatusController],
  providers: [
    InstanceRepository,
    UsageNoticeRepository,
    StatusService,
    ConnectClient,
    ConnectorService,
    HeartbeatCron,
    CommandPollerService,
    UsageEventSender,
  ],
})
export class HydraConnectModule {}
