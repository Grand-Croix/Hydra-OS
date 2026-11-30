import { Module } from '@nestjs/common';
import { EmailModule } from 'src/email/email.module';
import { PrismaModule } from 'src/prisma/prisma.module';

import { NotificationRetentionCron } from './notification-retention.cron';
import { NotificationService } from './notification.service';
import { NotificationsController } from './notifications.controller';

@Module({
  imports: [PrismaModule, EmailModule],
  providers: [NotificationService, NotificationRetentionCron],
  controllers: [NotificationsController],
  exports: [NotificationService],
})
export class NotificationsModule {}
